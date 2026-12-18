import type { FastifyRequest } from "fastify";
import type { Permission } from "@civitas/contracts";
import { requirePermission, type TenantContext } from "@civitas/tenancy";
import { authenticateBearer, type TokenVerifier } from "./auth.ts";

/**
 * Authenticates a bearer token and enforces a permission. The tenant comes
 * from the verified token (issued by the identity service after membership
 * checks), never from a client-supplied field.
 */
export async function requirePrincipal(
  request: FastifyRequest,
  verifyToken: TokenVerifier,
  permission: Permission,
): Promise<TenantContext> {
  const claims = await authenticateBearer(request, verifyToken);
  const context: TenantContext = {
    tenantId: claims.tid,
    userId: claims.sub,
    sessionId: claims.sid,
    role: claims.role,
    permissions: claims.perms,
  };
  requirePermission(context, permission);
  return context;
}
