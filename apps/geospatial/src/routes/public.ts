import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "@civitas/db";
import { NotFoundError } from "@civitas/service-kit";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { listPublicSupportPoints } from "../support-points.ts";
import { listPublicRisks } from "../risks.ts";
import {
  getPublicBusinessListing,
  listPublicBusinessListings,
  type PublicListingFilters,
} from "../business-listings.ts";
import {
  BUSINESS_CATEGORIES,
  coverageQuerySchema,
  listParamsSchema,
} from "@civitas/contracts";
import { listPublicToponyms } from "../toponymy.ts";
import { getCoverage } from "../coverage.ts";
import { z } from "zod";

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
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicSupportPoints(
      deps.pool,
      tenant.tenantId,
      params,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/risks", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicRisks(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  const publicListingQuerySchema = z.object({
    q: z.string().trim().max(200).optional(),
    category: z.enum(BUSINESS_CATEGORIES).optional(),
    parish: z.string().trim().max(100).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().nonnegative().default(0),
  });

  app.get("/public/business-listings", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const query = publicListingQuerySchema.parse(request.query);
    const filters: PublicListingFilters = {
      q: query.q,
      category: query.category,
      parish: query.parish,
    };
    const params = { limit: query.limit, offset: query.offset };
    const result = await listPublicBusinessListings(
      deps.pool,
      tenant.tenantId,
      filters,
      params,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/toponyms", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const params = listParamsSchema.parse(request.query);
    const { q } = z
      .object({ q: z.string().trim().min(1).max(200).optional() })
      .parse(request.query);
    const result = await listPublicToponyms(deps.pool, tenant.tenantId, params, q);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=60")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/coverage", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const point = coverageQuerySchema.parse(request.query);
    const result = await getCoverage(deps.pool, tenant.tenantId, point);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=60")
      .send(result);
  });

  app.get("/public/business-listings/:id", async (request, reply) => {
    const tenant = await resolveActiveTenant(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const item = await getPublicBusinessListing(deps.pool, tenant.tenantId, id);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(item);
  });
}
