import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import { NotFoundError } from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { listPublicIncidentPins } from "../incidents.ts";

export interface PublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

/**
 * Unauthenticated read path for the public map pins. Tenant comes from the
 * host (never from a query parameter); unknown or suspended tenants fail
 * closed. Only the sanitized pin projection is returned.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  app.get("/public-incidents", async (request, reply) => {
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    let tenant;
    try {
      tenant = await deps.resolveTenant(host);
    } catch {
      throw new NotFoundError("Unknown tenant");
    }
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    const items = await listPublicIncidentPins(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items });
  });
}
