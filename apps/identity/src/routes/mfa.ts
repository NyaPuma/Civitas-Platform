import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import type { Pool } from "@civitas/db";
import {
  authenticateRequest,
  ConflictError,
  decryptField,
  DUMMY_PASSWORD_HASH,
  encryptField,
  NotFoundError,
  ServiceUnavailableError,
  serializeCookie,
  UnauthorizedError,
  verifyPassword,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  type AccessTokenSigner,
  type SignedAccessToken,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  mfaDisableRequestSchema,
  mfaEnableRequestSchema,
  mfaVerifyRequestSchema,
  type SessionUser,
} from "@civitas/contracts";
import type { IdentityConfig } from "../config.ts";
import { assertOriginAllowed, loadSessionUser } from "../principal.ts";
import { createSession } from "../sessions.ts";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "../totp.ts";

export type MfaMode = "verify" | "enroll";

interface MfaUserRow {
  totp_secret_enc: string | null;
  totp_enabled_at: Date | null;
  is_platform_admin: boolean;
  email: string;
  password_hash: string;
}

/**
 * MFA policy: enrolled users verify; platform admins without MFA must
 * enroll at first login (no cookies until they do). Tenant admins are
 * prompted to enable MFA in settings (mandatory enrollment for them is a
 * roadmap follow-up, since forcing it retroactively would lock out every
 * existing municipal admin without a break-glass path).
 */
export async function mfaRequiredFor(
  pool: Pool,
  userId: string,
  sessionUser: SessionUser,
): Promise<MfaMode | null> {
  const result = await pool.query<MfaUserRow>(
    `SELECT totp_secret_enc, totp_enabled_at, is_platform_admin, email, password_hash
     FROM users WHERE id = $1`,
    [userId],
  );
  const user = result.rows[0];
  if (!user) return null;
  void sessionUser;
  if (user.totp_enabled_at && user.totp_secret_enc) return "verify";
  if (user.is_platform_admin) return "enroll";
  return null;
}

export async function issueMfaChallenge(
  pool: Pool,
  input: {
    token: string;
    userId: string;
    tenantId: string;
    sessionId: string;
    mode: MfaMode;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO mfa_challenges (token_hash, user_id, tenant_id, session_id, mode, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes')`,
    [
      createHash("sha256").update(input.token).digest("hex"),
      input.userId,
      input.tenantId,
      input.sessionId,
      input.mode,
    ],
  );
}

function setSessionCookies(
  reply: {
    header: (name: string, value: string[]) => unknown;
  },
  access: SignedAccessToken,
  refreshToken: string,
  refreshTtlSeconds: number,
  secure: boolean,
): void {
  const accessTtl = Math.max(
    1,
    Math.floor((access.expiresAt.getTime() - Date.now()) / 1000),
  );
  reply.header("set-cookie", [
    serializeCookie(ACCESS_COOKIE, access.token, {
      maxAgeSeconds: accessTtl,
      secure,
    }),
    serializeCookie(REFRESH_COOKIE, refreshToken, {
      maxAgeSeconds: refreshTtlSeconds,
      secure,
    }),
  ]);
}

export interface MfaRouteDeps {
  pool: Pool;
  signAccessToken: AccessTokenSigner;
  verifyToken: TokenVerifier;
  config: IdentityConfig;
}

export function registerMfaRoutes(app: FastifyInstance, deps: MfaRouteDeps): void {
  const { pool, signAccessToken, verifyToken, config } = deps;

  function requireEncryptionKey(): string {
    if (!config.fieldEncryptionKeyBase64) {
      throw new ServiceUnavailableError(
        "MFA is not configured on this deployment (FIELD_ENCRYPTION_KEY_BASE64 missing)",
      );
    }
    return config.fieldEncryptionKeyBase64;
  }

  async function loadUser(userId: string): Promise<MfaUserRow> {
    const result = await pool.query<MfaUserRow>(
      `SELECT totp_secret_enc, totp_enabled_at, is_platform_admin, email, password_hash
       FROM users WHERE id = $1`,
      [userId],
    );
    const user = result.rows[0];
    if (!user) throw new NotFoundError("User not found");
    return user;
  }

  app.post("/auth/mfa/verify", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const body = mfaVerifyRequestSchema.parse(request.body);
    const key = requireEncryptionKey();
    const tokenHash = createHash("sha256").update(body.challengeToken).digest("hex");
    const found = await pool.query<{
      id: string;
      user_id: string;
      tenant_id: string;
      session_id: string;
      mode: MfaMode;
      attempts: number;
    }>(
      `SELECT id, user_id, tenant_id, session_id, mode, attempts
       FROM mfa_challenges
       WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    const challenge = found.rows[0];
    if (!challenge) throw new UnauthorizedError("Invalid or expired MFA challenge");

    const user = await loadUser(challenge.user_id);
    const secret = user.totp_secret_enc
      ? decryptField(user.totp_secret_enc, key)
      : null;
    if (!secret || !verifyTotp(secret, body.code)) {
      const attempts = challenge.attempts + 1;
      await pool.query(
        `UPDATE mfa_challenges
         SET attempts = $2,
             consumed_at = CASE WHEN $2 >= 5 THEN now() ELSE consumed_at END
         WHERE id = $1`,
        [challenge.id, attempts],
      );
      if (attempts >= 5) {
        await pool.query("UPDATE sessions SET revoked_at = now() WHERE id = $1", [
          challenge.session_id,
        ]);
      }
      throw new UnauthorizedError("Invalid MFA code");
    }

    if (challenge.mode === "enroll") {
      await pool.query("UPDATE users SET totp_enabled_at = now() WHERE id = $1", [
        challenge.user_id,
      ]);
    }
    await pool.query("UPDATE mfa_challenges SET consumed_at = now() WHERE id = $1", [
      challenge.id,
    ]);
    // The pre-MFA session row never had its refresh token delivered; revoke
    // it and mint the real session now that MFA has passed.
    await pool.query("UPDATE sessions SET revoked_at = now() WHERE id = $1", [
      challenge.session_id,
    ]);
    const sessionUser = await loadSessionUser(pool, challenge.user_id, challenge.tenant_id);
    if (!sessionUser) throw new UnauthorizedError("Session is no longer valid");
    const session = await createSession(pool, {
      userId: challenge.user_id,
      tenantId: challenge.tenant_id,
      ttlSeconds: config.refreshTtlSeconds,
    });
    const access = await signAccessToken({
      userId: challenge.user_id,
      tenantId: challenge.tenant_id,
      sessionId: session.sessionId,
      role: sessionUser.role,
      permissions: sessionUser.permissions,
    });
    setSessionCookies(
      reply,
      access,
      session.refreshToken,
      config.refreshTtlSeconds,
      request.protocol === "https",
    );
    return reply.code(200).send(sessionUser);
  });

  app.get("/auth/mfa/status", async (request, reply) => {
    const claims = await authenticateRequest(request, verifyToken);
    const user = await loadUser(claims.sub);
    return reply.code(200).send({ enabled: Boolean(user.totp_enabled_at) });
  });

  app.post("/auth/mfa/setup", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const claims = await authenticateRequest(request, verifyToken);
    const key = requireEncryptionKey();
    const user = await loadUser(claims.sub);
    if (user.totp_enabled_at) throw new ConflictError("MFA is already enabled");
    const secret = generateTotpSecret();
    await pool.query("UPDATE users SET totp_secret_enc = $1, totp_enabled_at = NULL WHERE id = $2", [
      encryptField(secret, key),
      claims.sub,
    ]);
    return reply.code(200).send({
      secret,
      otpauthUrl: otpauthUrl(secret, user.email),
    });
  });

  app.post("/auth/mfa/enable", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const claims = await authenticateRequest(request, verifyToken);
    const body = mfaEnableRequestSchema.parse(request.body);
    const key = requireEncryptionKey();
    const user = await loadUser(claims.sub);
    if (!user.totp_secret_enc) throw new ConflictError("Run MFA setup first");
    if (!verifyTotp(decryptField(user.totp_secret_enc, key), body.code)) {
      throw new UnauthorizedError("Invalid MFA code");
    }
    await pool.query("UPDATE users SET totp_enabled_at = now() WHERE id = $1", [
      claims.sub,
    ]);
    return reply.code(200).send({ enabled: true });
  });

  app.post("/auth/mfa/disable", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const claims = await authenticateRequest(request, verifyToken);
    const body = mfaDisableRequestSchema.parse(request.body);
    const key = requireEncryptionKey();
    const user = await loadUser(claims.sub);
    const passwordValid = await verifyPassword(
      body.password,
      user.password_hash ?? DUMMY_PASSWORD_HASH,
    );
    if (!passwordValid || !user.totp_secret_enc) {
      throw new UnauthorizedError("Invalid credentials");
    }
    if (!verifyTotp(decryptField(user.totp_secret_enc, key), body.code)) {
      throw new UnauthorizedError("Invalid MFA code");
    }
    await pool.query(
      "UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL WHERE id = $1",
      [claims.sub],
    );
    return reply.code(200).send({ enabled: false });
  });
}

