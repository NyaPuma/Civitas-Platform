import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "@civitas/db";
import { NotFoundError } from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { listPublicSupportPoints } from "../support-points.ts";
import { listPublicRisks } from "../risks.ts";

export interface PublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

/**
 * Unauthenticated read paths for the public portal. Tenant comes from the host
 * (never a query parameter); unknown or suspended tenants fail closed.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  async function resolveActiveTenant(request: FastifyRequest) {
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
    return tenant;
  }

  app.get("/public/support-points", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const items = await listPublicSupportPoints(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", items });
  });

  app.get("/public/risks", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const items = await listPublicRisks(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", items });
  });
}
