import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";

export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface CreatedSession {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

export async function createSession(
  client: Pool | PoolClient,
  input: { userId: string; tenantId: string; ttlSeconds: number },
): Promise<CreatedSession> {
  const refreshToken = newRefreshToken();
  const result = await client.query<{ id: string; expires_at: Date }>(
    `INSERT INTO sessions (user_id, tenant_id, refresh_token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))
     RETURNING id, expires_at`,
    [
      input.userId,
      input.tenantId,
      hashRefreshToken(refreshToken),
      input.ttlSeconds,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Session insert returned no row");
  return { sessionId: row.id, refreshToken, expiresAt: row.expires_at };
}

export interface RotatedSession extends CreatedSession {
  userId: string;
  tenantId: string;
}

/**
 * Single-use refresh rotation: the presented token is revoked and a new one
 * is issued in the same transaction. Reuse of a rotated token fails.
 */
export async function rotateSession(
  pool: Pool,
  presentedToken: string,
  ttlSeconds: number,
): Promise<RotatedSession | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{
      id: string;
      user_id: string;
      tenant_id: string;
    }>(
      `SELECT id, user_id, tenant_id FROM sessions
       WHERE refresh_token_hash = $1
         AND revoked_at IS NULL
         AND expires_at > now()
       FOR UPDATE`,
      [hashRefreshToken(presentedToken)],
    );
    const existing = result.rows[0];
    if (!existing) {
      await client.query("ROLLBACK");
      return null;
    }
    await client.query(
      "UPDATE sessions SET revoked_at = now(), last_used_at = now() WHERE id = $1",
      [existing.id],
    );
    const created = await createSession(client, {
      userId: existing.user_id,
      tenantId: existing.tenant_id,
      ttlSeconds,
    });
    await client.query("COMMIT");
    return {
      ...created,
      userId: existing.user_id,
      tenantId: existing.tenant_id,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeSession(
  pool: Pool,
  refreshToken: string,
): Promise<void> {
  await pool.query(
    "UPDATE sessions SET revoked_at = now() WHERE refresh_token_hash = $1 AND revoked_at IS NULL",
    [hashRefreshToken(refreshToken)],
  );
}
