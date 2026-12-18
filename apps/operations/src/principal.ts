import type { FastifyRequest } from "fastify";
import type { Permission } from "@civitas/contracts";
import {
  authenticateBearer,
  type TokenVerifier,
} from "@civitas/service-kit";
import { requirePermission, type TenantContext } from "@civitas/tenancy";
import type { RequestContext } from "./incidents.ts";

/**
 * The tenant comes from the verified access token (signed by the identity
 * service after membership checks), never from a client-supplied field.
 */
export async function requirePrincipal(
  request: FastifyRequest,
  verifyToken: TokenVerifier,
  permission: Permission,
): Promise<RequestContext> {
  const claims = await authenticateBearer(request, verifyToken);
  const context: TenantContext = {
    tenantId: claims.tid,
    userId: claims.sub,
    sessionId: claims.sid,
    role: claims.role,
    permissions: claims.perms,
  };
  requirePermission(context, permission);
  return { ...context, correlationId: request.id };
}
