import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  ForbiddenError,
  ServiceUnavailableError,
  UnauthorizedError,
  encryptField,
  serializeCookie,
  clearedCookie,
  cookieValue,
  authenticateBearer,
  authenticateRequest,
  DUMMY_PASSWORD_HASH,
  verifyPassword,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  type AccessTokenSigner,
  type SignedAccessToken,
  type TokenVerifier,
} from "@civitas/service-kit";
import { randomBytes } from "node:crypto";
import {
  loginRequestSchema,
  updateUserLocaleRequestSchema,
  type SessionUser,
} from "@civitas/contracts";
import { requestHost } from "@civitas/tenancy";
import type { IdentityConfig } from "../config.ts";
import type { TenantRegistry } from "../tenant-registry.ts";
import {
  createSession,
  revokeSession,
  rotateSession,
} from "../sessions.ts";
import { assertOriginAllowed, loadSessionUser } from "../principal.ts";
import { generateTotpSecret, otpauthUrl } from "../totp.ts";
import { issueMfaChallenge, mfaRequiredFor } from "./mfa.ts";

export interface AuthRouteDeps {
  pool: Pool;
  registry: TenantRegistry;
  signAccessToken: AccessTokenSigner;
  verifyToken: TokenVerifier;
  config: IdentityConfig;
}

function authCookies(
  access: SignedAccessToken,
  refreshToken: string,
  refreshTtlSeconds: number,
  secure: boolean,
): string[] {
  const accessTtl = Math.max(
    1,
    Math.floor((access.expiresAt.getTime() - Date.now()) / 1000),
  );
  return [
    serializeCookie(ACCESS_COOKIE, access.token, {
      maxAgeSeconds: accessTtl,
      secure,
    }),
    serializeCookie(REFRESH_COOKIE, refreshToken, {
      maxAgeSeconds: refreshTtlSeconds,
      secure,
    }),
  ];
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRouteDeps,
): void {
  const { pool, registry, signAccessToken, verifyToken, config } = deps;

  app.post("/auth/login", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const body = loginRequestSchema.parse(request.body);
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: config.trustProxy,
    });
    const tenant = host ? await registry.resolveHost(host) : null;
    if (!tenant) throw new UnauthorizedError("Invalid credentials");
    if (tenant.status !== "active") {
      throw new ForbiddenError("Tenant is suspended");
    }

    const userResult = await pool.query<{
      id: string;
      password_hash: string;
      status: string;
    }>("SELECT id, password_hash, status FROM users WHERE email = $1", [
      body.email.trim().toLowerCase(),
    ]);
    const user = userResult.rows[0];
    const passwordValid = await verifyPassword(
      body.password,
      user?.password_hash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || user.status !== "active" || !passwordValid) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const sessionUser = await loadSessionUser(pool, user.id, tenant.tenantId);
    if (!sessionUser) throw new UnauthorizedError("Invalid credentials");

    // MFA gate: enrolled users verify a TOTP code; platform admins and
    // tenant admins without MFA must enroll before any cookie is issued.
    const mfaMode = await mfaRequiredFor(pool, user.id, sessionUser);
    if (mfaMode) {
      if (!config.fieldEncryptionKeyBase64) {
        throw new ServiceUnavailableError(
          "MFA is not configured on this deployment (FIELD_ENCRYPTION_KEY_BASE64 missing)",
        );
      }
      let enrollmentSecret: string | undefined;
      if (mfaMode === "enroll") {
        enrollmentSecret = generateTotpSecret();
        await pool.query("UPDATE users SET totp_secret_enc = $1 WHERE id = $2", [
          encryptField(enrollmentSecret, config.fieldEncryptionKeyBase64),
          user.id,
        ]);
      }
      const session = await createSession(pool, {
        userId: user.id,
        tenantId: tenant.tenantId,
        ttlSeconds: config.refreshTtlSeconds,
      });
      const challengeToken = randomBytes(32).toString("base64url");
      await issueMfaChallenge(pool, {
        token: challengeToken,
        userId: user.id,
        tenantId: tenant.tenantId,
        sessionId: session.sessionId,
        mode: mfaMode,
      });
      return reply.code(200).header("cache-control", "no-store").send({
        mfaRequired: true,
        enrollmentRequired: mfaMode === "enroll",
        challengeToken,
        ...(enrollmentSecret
          ? {
              enrollmentSecret,
              otpauthUrl: otpauthUrl(enrollmentSecret, sessionUser.email),
            }
          : {}),
      });
    }

    const session = await createSession(pool, {
      userId: user.id,
      tenantId: tenant.tenantId,
      ttlSeconds: config.refreshTtlSeconds,
    });
    const access = await signAccessToken({
      userId: user.id,
      tenantId: tenant.tenantId,
      sessionId: session.sessionId,
      role: sessionUser.role,
      permissions: sessionUser.permissions,
    });
    reply.header(
      "set-cookie",
      authCookies(access, session.refreshToken, config.refreshTtlSeconds, request.protocol === "https"),
    );
    return reply.code(200).send(sessionUser);
  });

  app.post("/auth/refresh", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const presented = cookieValue(request.headers.cookie, REFRESH_COOKIE);
    if (!presented) throw new UnauthorizedError("Missing refresh token");
    const rotated = await rotateSession(
      pool,
      presented,
      config.refreshTtlSeconds,
    );
    if (!rotated) throw new UnauthorizedError("Invalid refresh token");
    const sessionUser = await loadSessionUser(
      pool,
      rotated.userId,
      rotated.tenantId,
    );
    if (!sessionUser) {
      await revokeSession(pool, rotated.refreshToken);
      throw new UnauthorizedError("Session is no longer valid");
    }
    const access = await signAccessToken({
      userId: rotated.userId,
      tenantId: rotated.tenantId,
      sessionId: rotated.sessionId,
      role: sessionUser.role,
      permissions: sessionUser.permissions,
    });
    reply.header(
      "set-cookie",
      authCookies(access, rotated.refreshToken, config.refreshTtlSeconds, request.protocol === "https"),
    );
    return reply.code(200).send(sessionUser);
  });

  app.post("/auth/logout", async (request, reply) => {
    assertOriginAllowed(request, config.webAllowedOrigins);
    const presented = cookieValue(request.headers.cookie, REFRESH_COOKIE);
    if (presented) await revokeSession(pool, presented);
    const secure = request.protocol === "https";
    reply.header("set-cookie", [
      clearedCookie(ACCESS_COOKIE, secure),
      clearedCookie(REFRESH_COOKIE, secure),
    ]);
    return reply.code(204).send();
  });

  app.get("/auth/me", async (request, reply) => {
    const claims = await authenticateRequest(request, verifyToken);
    const sessionUser: SessionUser | null = await loadSessionUser(
      pool,
      claims.sub,
      claims.tid,
    );
    if (!sessionUser) throw new UnauthorizedError("Session is no longer valid");
    return reply.code(200).send(sessionUser);
  });

  app.put("/auth/locale", async (request, reply) => {
    const claims = await authenticateBearer(request, verifyToken);
    const body = updateUserLocaleRequestSchema.parse(request.body);
    await pool.query("UPDATE users SET locale = $1 WHERE id = $2", [
      body.locale,
      claims.sub,
    ]);
    return reply.code(200).send({ locale: body.locale });
  });
}
