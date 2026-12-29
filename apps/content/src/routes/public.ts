import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  NotFoundError,
} from "@civitas/service-kit";
import {
  createAlertSubscriptionRequestSchema,
  EVENT_CATEGORIES,
  listParamsSchema,
  unsubscribeAlertRequestSchema,
} from "@civitas/contracts";
import { requestHost, type TenantResolver } from "@civitas/tenancy";
import {
  getPublicNoticeCertificate,
  listPublicNoticeArchive,
  listPublicNotices,
} from "../notices.ts";
import { buildEventsIcs, listPublicEvents } from "../events.ts";
import { listPublicFaqs } from "../faqs.ts";
import { listPublicServiceStatus } from "../service-status.ts";
import { listPublicServiceDirectory } from "../service-directory.ts";
import {
  createAlertSubscription,
  unsubscribeAlert,
} from "../alert-subscriptions.ts";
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

  const publicEventFiltersSchema = z.object({
    category: z.enum(EVENT_CATEGORIES).optional(),
    parish: z.string().trim().min(1).max(120).optional(),
  });

  app.get("/public/events", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const filters = publicEventFiltersSchema.parse(request.query);
    const result = await listPublicEvents(deps.pool, tenant.tenantId, params, filters);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/events.ics", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const filters = publicEventFiltersSchema.parse(request.query);
    const result = await listPublicEvents(
      deps.pool,
      tenant.tenantId,
      { limit: 200, offset: 0 },
      filters,
    );
    const ics = buildEventsIcs(
      result.items,
      tenant.name ?? tenant.slug ?? "Municipal events",
    );
    return reply
      .code(200)
      .header("cache-control", "public, max-age=300")
      .header("content-type", "text/calendar; charset=utf-8")
      .send(ics);
  });

  app.get("/public/notices/archive", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicNoticeArchive(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/notices/:id/certificate", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const item = await getPublicNoticeCertificate(deps.pool, tenant.tenantId, id);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=300")
      .send(item);
  });

  app.get("/public/faqs", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicFaqs(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/service-status", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicServiceStatus(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.get("/public/service-directory", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const params = listParamsSchema.parse(request.query);
    const result = await listPublicServiceDirectory(deps.pool, tenant.tenantId, params);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ tenantName: tenant.name ?? tenant.slug ?? "", ...result });
  });

  app.post("/public/alert-subscriptions", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const body = createAlertSubscriptionRequestSchema.parse(request.body);
    const result = await createAlertSubscription(deps.pool, tenant.tenantId, body);
    return reply.code(201).header("cache-control", "no-store").send(result);
  });

  app.post("/public/alert-subscriptions/unsubscribe", async (request, reply) => {
    const tenant = await resolveHostTenant(request);
    const body = unsubscribeAlertRequestSchema.parse(request.body);
    await unsubscribeAlert(deps.pool, tenant.tenantId, body.token);
    return reply.code(204).header("cache-control", "no-store").send();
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
