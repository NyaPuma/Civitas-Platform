import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { NotFoundError } from "@civitas/service-kit";
import {
  requestHost,
  type HostTenant,
  type TenantResolver,
} from "@civitas/tenancy";
import {
  getPublicBudgetCycle,
  listPublicBudgetCycles,
} from "../participation.ts";

export interface PublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

const idParamsSchema = z.object({ id: z.string().uuid() });

/**
 * Host-resolved tenant for an anonymous request. Unknown, suspended or failing
 * resolution all answer the same 404 so a probe cannot tell tenants apart.
 */
async function requireTenant(
  request: FastifyRequest,
  deps: PublicRouteDeps,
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
 * Unauthenticated read path for the citizen participation portal. The tenant
 * comes from the host (never from a query parameter or body) and only
 * non-draft cycles are projected.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  app.get("/public/participation/cycles", async (request, reply) => {
    const tenant = await requireTenant(request, deps);
    const items = await listPublicBudgetCycles(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", items });
  });

  app.get("/public/participation/cycles/:id", async (request, reply) => {
    const tenant = await requireTenant(request, deps);
    const parsed = idParamsSchema.safeParse(request.params);
    if (!parsed.success) throw new NotFoundError("Budget cycle not found");
    const cycle = await getPublicBudgetCycle(
      deps.pool,
      tenant.tenantId,
      parsed.data.id,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(cycle);
  });
}
