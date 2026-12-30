import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  BadRequestError,
  NotFoundError,
} from "@civitas/service-kit";
import { normalizeHost, requestHost } from "@civitas/tenancy";
import type { TenantRegistry } from "../tenant-registry.ts";
import { getTenantLogo } from "../tenant-branding.ts";

const resolveQuerySchema = z.object({ host: z.string().min(1).max(300) });

export interface InternalRouteDeps {
  registry: TenantRegistry;
  pool: Pool;
  trustProxy: boolean;
}

export function registerInternalRoutes(
  app: FastifyInstance,
  deps: InternalRouteDeps,
): void {
  app.get("/internal/tenants/resolve", async (request, reply) => {
    const query = resolveQuerySchema.parse(request.query);
    const host = normalizeHost(query.host);
    if (!host) throw new BadRequestError("Invalid host");
    const tenant = await deps.registry.resolveHost(host);
    if (!tenant) {
      return reply.code(404).send({
        error: { code: "tenant_not_found", message: "Unknown tenant host" },
      });
    }
    return reply.code(200).send({
      tenantId: tenant.tenantId,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
      defaultLocale: tenant.defaultLocale,
      timeZone: tenant.timeZone,
      basemapTilesUrl: tenant.basemapTilesUrl,
      branding: tenant.branding,
    });
  });

  app.get("/public/tenant-info", async (request, reply) => {
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    const tenant = await deps.registry.resolveHost(host);
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    const profile = await deps.pool.query<{
      emergency_phone: string | null;
      email: string | null;
      address: string | null;
      website: string | null;
    }>(
      `SELECT emergency_phone, email, address, website
       FROM tenant_profiles WHERE tenant_id = $1`,
      [tenant.tenantId],
    );
    const row = profile.rows[0];
    return reply
      .code(200)
      .header("cache-control", "public, max-age=30")
      .send({
        tenantId: tenant.tenantId,
        slug: tenant.slug ?? "",
        name: tenant.name ?? "",
        emergencyPhone: row?.emergency_phone ?? null,
        email: row?.email ?? null,
        address: row?.address ?? null,
        website: row?.website ?? null,
        defaultLocale: tenant.defaultLocale,
        timeZone: tenant.timeZone,
        basemapTilesUrl: tenant.basemapTilesUrl,
        branding: tenant.branding,
      });
  });

  app.get("/public/tenant-logo", async (request, reply) => {
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as string | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    const tenant = await deps.registry.resolveHost(host);
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    const logo = await getTenantLogo(deps.pool, tenant.tenantId);
    if (!logo) throw new NotFoundError("Tenant logo not found");
    const etag = `"logo-${logo.version}"`;
    reply
      .header("cache-control", "public, max-age=300")
      .header("etag", etag)
      .header("x-content-type-options", "nosniff");
    if (request.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    return reply.code(200).header("content-type", logo.contentType).send(logo.bytes);
  });
}
