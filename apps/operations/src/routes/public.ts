import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  NotFoundError,
  RateLimitError,
  type QuotaBackend,
  type QuotaResult,
} from "@civitas/service-kit";
import { publicReportRequestSchema } from "@civitas/contracts";
import { requestHost, type HostTenant, type TenantResolver } from "@civitas/tenancy";
import {
  createPublicReport,
  generateTrackingCode,
  getPublicTracking,
  listPublicIncidentPins,
} from "../incidents.ts";

export interface PublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  /** Anonymous report bucket, keyed per tenant+IP by the route. */
  publicReportQuota: QuotaBackend;
  /** Per-tenant ceiling across every IP, so rotated forwarded addresses
   * cannot bypass the limiter entirely. */
  publicReportGlobalQuota: QuotaBackend;
  /** Acceptance target for a new public report, in hours. */
  publicReportSlaHours: number;
  /** Anonymous tracking lookups per tenant+IP. */
  publicTrackQuota: QuotaBackend;
  /** Anonymous tracking lookups per tenant across all IPs. */
  publicTrackGlobalQuota: QuotaBackend;
}

const trackingQuerySchema = z.object({
  code: z.string().trim().min(1).max(100),
});

/**
 * Rate-limit identity for an anonymous request. With trustProxy the web server
 * is the only trusted hop, so only the rightmost X-Forwarded-For entry - the
 * address that hop actually saw - is used; the client-supplied prefix is
 * ignored. Without a proxy the socket address is the client.
 */
function clientAddress(request: FastifyRequest, trustProxy: boolean): string {
  const socketAddress = request.socket.remoteAddress ?? "unknown";
  if (!trustProxy) return socketAddress;
  const chain = String(request.headers["x-forwarded-for"] ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return chain.at(-1) ?? socketAddress;
}

/**
 * Host-resolved tenant for an anonymous request. Unknown, suspended or
 * failing resolution all fail closed with the same 404 so a probe cannot tell
 * tenants apart.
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
 * Unauthenticated paths for the public map. Tenant comes from the host (never
 * from a query parameter or body); unknown tenants fail closed.
 */
export function registerPublicRoutes(
  app: FastifyInstance,
  deps: PublicRouteDeps,
): void {
  app.get("/public-incidents", async (request, reply) => {
    const tenant = await requireTenant(request, deps);
    const items = await listPublicIncidentPins(deps.pool, tenant.tenantId);
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({ items });
  });

  app.get("/public/incidents/track", async (request, reply) => {
    const tenant = await requireTenant(request, deps);
    const parsed = trackingQuerySchema.safeParse(request.query);
    if (!parsed.success) throw new NotFoundError("Incident not found");

    let decision: QuotaResult;
    try {
      decision = await deps.publicTrackQuota.consume(
        `${tenant.tenantId}:${clientAddress(request, deps.trustProxy)}`,
      );
      if (decision.allowed) {
        decision = await deps.publicTrackGlobalQuota.consume(tenant.tenantId);
      }
    } catch {
      request.log.warn("public tracking rate limit unavailable; allowing request");
      decision = { allowed: true, retryAfterSeconds: 0 };
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);

    const tracking = await getPublicTracking(
      deps.pool,
      tenant.tenantId,
      parsed.data.code,
    );
    return reply
      .code(200)
      .header("cache-control", "private, no-store")
      .send(tracking);
  });

  app.post("/public/reports", async (request, reply) => {
    const tenant = await requireTenant(request, deps);
    const input = publicReportRequestSchema.parse(request.body);

    // Honeypot: a filled invisible field means a bot. Reply exactly like a
    // real submission (a fresh reference and format-valid fake tracking
    // code) but write nothing, so the bot cannot tell the difference.
    if (input.honeypot) {
      return reply
        .code(201)
        .send({
          reference: randomUUID(),
          trackingCode: generateTrackingCode(),
          merged: false,
        });
    }

    let decision: QuotaResult;
    try {
      decision = await deps.publicReportQuota.consume(
        `${tenant.tenantId}:${clientAddress(request, deps.trustProxy)}`,
      );
      // Only a client inside its own bucket spends the shared tenant budget,
      // so one blocked address cannot drain it for everybody.
      if (decision.allowed) {
        decision = await deps.publicReportGlobalQuota.consume(tenant.tenantId);
      }
    } catch {
      // Redis outage: fail open for anonymous reports (moderation and the
      // database constraints still bound the damage) and keep the failure
      // visible in the logs. A boot-time Redis outage degrades to the
      // per-process limiter inside createQuotaBackend instead.
      request.log.warn("public report rate limit unavailable; allowing request");
      decision = { allowed: true, retryAfterSeconds: 0 };
    }
    if (!decision.allowed) throw new RateLimitError(decision.retryAfterSeconds);

    const report = await createPublicReport(
      deps.pool,
      tenant.tenantId,
      input,
      request.id,
      { slaHours: deps.publicReportSlaHours },
    );
    return reply.code(201).send(report);
  });
}
