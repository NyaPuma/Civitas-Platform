import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  authenticateRequest,
  clearedCookie,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  UnauthorizedError,
  verifyPassword,
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  type TokenVerifier,
} from "@civitas/service-kit";
import { deleteMeRequestSchema, type UserSession } from "@civitas/contracts";
import { loadSessionUser } from "../principal.ts";
import type { IdentityConfig } from "../config.ts";

export interface AccountRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  config: IdentityConfig;
}

interface SessionListRow {
  id: string;
  tenant_id: string;
  created_at: Date;
  expires_at: Date;
  last_used_at: Date | null;
}

export function registerAccountRoutes(
  app: FastifyInstance,
  deps: AccountRouteDeps,
): void {
  const { pool, verifyToken, config } = deps;

  app.get("/auth/sessions", async (request, reply) => {
    const claims = await authenticateRequest(request, verifyToken);
    const result = await pool.query<SessionListRow>(
      `SELECT id, tenant_id, created_at, expires_at, last_used_at
       FROM sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC, id`,
      [claims.sub],
    );
    const items: UserSession[] = result.rows.map((row) => ({
      id: row.id,
      tenantId: row.tenant_id,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      lastUsedAt: row.last_used_at?.toISOString() ?? null,
      current: row.id === claims.sid,
    }));
    return reply.code(200).send({ items });
  });

  app.delete(
    "/auth/sessions/:id",
    async (request, reply) => {
      const claims = await authenticateRequest(request, verifyToken);
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const result = await pool.query(
        `UPDATE sessions SET revoked_at = now()
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [id, claims.sub],
      );
      if (result.rowCount === 0) {
        throw new UnauthorizedError("Session not found");
      }
      if (id === claims.sid) {
        const secure = request.protocol === "https";
        reply.header("set-cookie", [
          clearedCookie(ACCESS_COOKIE, secure),
          clearedCookie(REFRESH_COOKIE, secure),
        ]);
      }
      void config;
      return reply.code(204).send();
    },
  );

  app.get("/auth/me/export", async (request, reply) => {
    const claims = await authenticateRequest(request, verifyToken);
    const sessionUser = await loadSessionUser(pool, claims.sub, claims.tid);
    if (!sessionUser) throw new UnauthorizedError("Session is no longer valid");
    const memberships = await pool.query<{ tenant_id: string; role: string; created_at: Date }>(
      "SELECT tenant_id, role, created_at FROM memberships WHERE user_id = $1 ORDER BY created_at",
      [claims.sub],
    );
    const sessions = await pool.query<SessionListRow>(
      `SELECT id, tenant_id, created_at, expires_at, last_used_at
       FROM sessions WHERE user_id = $1 ORDER BY created_at DESC`,
      [claims.sub],
    );
    const user = await pool.query<{
      email: string;
      display_name: string;
      status: string;
      locale: string | null;
      created_at: Date;
      totp_enabled_at: Date | null;
    }>(
      "SELECT email, display_name, status, locale, created_at, totp_enabled_at FROM users WHERE id = $1",
      [claims.sub],
    );
    const row = user.rows[0];
    return reply
      .code(200)
      .header("content-disposition", 'attachment; filename="civitas-data-export.json"')
      .send({
        exportedAt: new Date().toISOString(),
        profile: row
          ? {
              email: row.email,
              displayName: row.display_name,
              status: row.status,
              locale: row.locale,
              createdAt: row.created_at.toISOString(),
              mfaEnabled: Boolean(row.totp_enabled_at),
            }
          : null,
        currentTenant: {
          tenantId: sessionUser.tenantId,
          tenantSlug: sessionUser.tenantSlug,
          role: sessionUser.role,
          permissions: sessionUser.permissions,
        },
        memberships: memberships.rows.map((item) => ({
          tenantId: item.tenant_id,
          role: item.role,
          createdAt: item.created_at.toISOString(),
        })),
        sessions: sessions.rows.map((item) => ({
          id: item.id,
          tenantId: item.tenant_id,
          createdAt: item.created_at.toISOString(),
          expiresAt: item.expires_at.toISOString(),
          lastUsedAt: item.last_used_at?.toISOString() ?? null,
        })),
      });
  });

  app.delete("/auth/me", async (request, reply) => {
    const claims = await authenticateRequest(request, verifyToken);
    const body = deleteMeRequestSchema.parse(request.body);
    const userResult = await pool.query<{ password_hash: string; status: string }>(
      "SELECT password_hash, status FROM users WHERE id = $1",
      [claims.sub],
    );
    const user = userResult.rows[0];
    const passwordValid = await verifyPassword(
      body.password,
      user?.password_hash ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || user.status !== "active" || !passwordValid) {
      throw new UnauthorizedError("Invalid credentials");
    }
    // Erasure: anonymize identifiers, disable the account, revoke every
    // session. Membership rows remain (soft-disabled at the user level).
    const replacementHash = await hashPassword(
      `erased-${crypto.randomUUID()}-${Date.now()}`,
    );
    await pool.query(
      `UPDATE users
       SET email = $2, display_name = 'Deleted user', password_hash = $3,
           status = 'disabled', totp_secret_enc = NULL, totp_enabled_at = NULL,
           locale = NULL
       WHERE id = $1`,
      [claims.sub, `deleted-${claims.sub}@invalid.civitas`, replacementHash],
    );
    await pool.query(
      "UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [claims.sub],
    );
    const secure = request.protocol === "https";
    reply.header("set-cookie", [
      clearedCookie(ACCESS_COOKIE, secure),
      clearedCookie(REFRESH_COOKIE, secure),
    ]);
    return reply.code(204).send();
  });
}
