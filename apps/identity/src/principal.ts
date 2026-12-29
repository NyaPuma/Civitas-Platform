import type { FastifyRequest } from "fastify";
import { ForbiddenError } from "@civitas/service-kit";
import type { Role, SessionUser } from "@civitas/contracts";
import { permissionsForRole } from "@civitas/contracts";
import type { Pool } from "@civitas/db";
import { isAllowedOrigin } from "@civitas/tenancy";

export interface SessionUserRow {
  id: string;
  email: string;
  display_name: string;
  user_status: string;
  tenant_id: string;
  slug: string;
  tenant_name: string;
  tenant_status: string;
  role: Role;
  is_platform_admin: boolean;
  mfa_enabled: boolean;
  locale: string | null;
}

/**
 * Loads the live membership and tenant state. Token claims are a cache of
 * this state, never a replacement for it at session-sensitive boundaries.
 */
export async function loadSessionUser(
  pool: Pool,
  userId: string,
  tenantId: string,
): Promise<SessionUser | null> {
  const result = await pool.query<SessionUserRow>(
    `SELECT u.id, u.email, u.display_name, u.status AS user_status,
            u.is_platform_admin, (u.totp_enabled_at IS NOT NULL) AS mfa_enabled, u.locale,
            t.id AS tenant_id, t.slug, t.name AS tenant_name,
            t.status AS tenant_status, m.role
     FROM users u
     JOIN tenants t ON t.id = $2
     JOIN memberships m ON m.user_id = u.id AND m.tenant_id = t.id
     WHERE u.id = $1`,
    [userId, tenantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  if (row.user_status !== "active" || row.tenant_status !== "active") return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    tenantId: row.tenant_id,
    tenantSlug: row.slug,
    tenantName: row.tenant_name,
    role: row.role,
    permissions: [...permissionsForRole(row.role)],
    platformAdmin: row.is_platform_admin,
    mfaEnabled: row.mfa_enabled,
    locale: row.locale,
  };
}

export function assertOriginAllowed(
  request: FastifyRequest,
  allowedOrigins: readonly string[],
): void {
  const origin = request.headers.origin;
  if (!origin) return; // Non-browser caller (internal service, CLI, tests).
  if (!isAllowedOrigin(origin, allowedOrigins)) {
    throw new ForbiddenError("Origin not allowed");
  }
}
