import type { FastifyRequest } from "fastify";
import { NotFoundError } from "@civitas/service-kit";
import {
  requestHost,
  type HostTenant,
  type TenantResolver,
} from "@civitas/tenancy";

export interface HostTenantDeps {
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

/**
 * Host-resolved tenant for an anonymous request. Unknown, suspended or
 * failing resolution all answer the same 404 so a probe cannot tell tenants
 * apart. The browser never supplies the tenant.
 */
export async function requireHostTenant(
  request: FastifyRequest,
  deps: HostTenantDeps,
): Promise<HostTenant> {
  const host = requestHost({
    host: request.headers.host,
    forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
    trustProxy: deps.trustProxy,
  });
  if (!host) throw new NotFoundError("Unknown tenant");
  let tenant: HostTenant | null;
  try {
    tenant = await deps.resolveTenant(host);
  } catch {
    throw new NotFoundError("Unknown tenant");
  }
  if (!tenant || tenant.status !== "active") {
    throw new NotFoundError("Unknown tenant");
  }
  return tenant;
}

/**
 * Rate-limit identity for an anonymous request. With trustProxy the web
 * server is the only trusted hop, so only the rightmost X-Forwarded-For entry
 * - the address that hop actually saw - is used; the client-supplied prefix
 * is ignored. Without a proxy the socket address is the client.
 */
export function clientAddress(
  request: FastifyRequest,
  trustProxy: boolean,
): string {
  const socketAddress = request.socket.remoteAddress ?? "unknown";
  if (!trustProxy) return socketAddress;
  const chain = String(request.headers["x-forwarded-for"] ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return chain.at(-1) ?? socketAddress;
}
