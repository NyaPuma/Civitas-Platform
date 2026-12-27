import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  NotFoundError,
} from "@civitas/service-kit";
import { listParamsSchema } from "@civitas/contracts";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import { listPublicNotices } from "../notices.ts";
import { listPublicEvents } from "../events.ts";
import {
  getPublicEditorialArticle,
  listPublicEditorialArticles,
} from "../editorial.ts";
import {
  getPublicJobPosting,
  listPublicJobPostings,
} from "../jobs.ts";

export interface PublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

/**
 * Unauthenticated read path for the public portal. Tenant comes from the host
 * (never from a query parameter); unknown or suspended tenants fail closed.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  async function resolveHostTenant(request: FastifyRequest) {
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

  app.get("/public/notices", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicNotices(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/events", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicEvents(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/editorial/articles", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicEditorialArticles(
      deps.pool,
      tenant.tenantId,
      params,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/editorial/articles/:id", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const item = await getPublicEditorialArticle(deps.pool, tenant.tenantId, id);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(item);
  });

  app.get("/public/jobs", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicJobPostings(
      deps.pool,
      tenant.tenantId,
      params,
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/jobs/:id", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const item = await getPublicJobPosting(deps.pool, tenant.tenantId, id);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send(item);
  });
}
