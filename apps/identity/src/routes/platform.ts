import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  BadRequestError,
  hashPassword,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  provisionTenantRequestSchema,
  updateTenantBrandingRequestSchema,
  updateTenantStatusRequestSchema,
  uploadTenantLogoRequestSchema,
  type ListPlatformTenantsResponse,
  type ProvisionTenantResponse,
} from "@civitas/contracts";
import { normalizeHost } from "@civitas/tenancy";
import { authenticateBearer } from "@civitas/service-kit";
import { assertBrandingContrast, BrandingContrastError } from "../branding-contrast.ts";
import {
  deleteTenantLogo,
  getTenantBranding,
  updateTenantBranding,
  uploadTenantLogo,
} from "../tenant-branding.ts";
import { hostsForTenant } from "../tenant-registry.ts";

export interface PlatformRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  invalidateHosts?: (domains: string[]) => Promise<void>;
}

export function registerPlatformRoutes(
  app: FastifyInstance,
  deps: PlatformRouteDeps,
): void {
  const { pool, verifyToken } = deps;

  async function requirePlatformAdmin(
    request: Parameters<typeof authenticateBearer>[0],
  ) {
    const claims = await authenticateBearer(request, verifyToken);
    const admin = await pool.query<{ is_platform_admin: boolean }>(
      "SELECT is_platform_admin FROM users WHERE id = $1 AND status = 'active'",
      [claims.sub],
    );
    if (!admin.rows[0]?.is_platform_admin) {
      throw new ForbiddenError("Platform administrator required");
    }
    return claims;
  }

  app.get("/platform/tenants", async (request, reply) => {
    await requirePlatformAdmin(request);
    const result = await pool.query<{
      id: string;
      slug: string;
      name: string;
      status: "active" | "suspended";
      created_at: Date;
      domains: string[];
    }>(
      `SELECT t.id, t.slug, t.name, t.status, t.created_at,
              coalesce(array_agg(d.domain ORDER BY d.domain)
                       FILTER (WHERE d.domain IS NOT NULL), '{}') AS domains
       FROM tenants t
       LEFT JOIN tenant_domains d ON d.tenant_id = t.id
       GROUP BY t.id
       ORDER BY t.created_at ASC, t.id ASC`,
    );
    const response: ListPlatformTenantsResponse = {
      items: result.rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        status: row.status,
        domains: row.domains,
        createdAt: row.created_at.toISOString(),
      })),
    };
    return reply.code(200).send(response);
  });

  app.patch("/platform/tenants/:id/status", async (request, reply) => {
    const claims = await requirePlatformAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateTenantStatusRequestSchema.parse(request.body);
    const result = await pool.query<{ id: string; slug: string; status: string }>(
      `UPDATE tenants SET status = $2, updated_at = now()
       WHERE id = $1
       RETURNING id, slug, status`,
      [id, body.status],
    );
    const tenant = result.rows[0];
    if (!tenant) throw new NotFoundError("Tenant not found");
    // The host -> tenant lookup is cached briefly; a status change must be
    // visible immediately at login and on public pages.
    const domains = await pool.query<{ domain: string }>(
      "SELECT domain FROM tenant_domains WHERE tenant_id = $1",
      [tenant.id],
    );
    await deps.invalidateHosts?.(domains.rows.map((row) => row.domain));
    request.log.info(
      { tenantId: tenant.id, status: tenant.status, actorId: claims.sub },
      "tenant status changed",
    );
    return reply.code(200).send(tenant);
  });

  async function requireTenant(id: string): Promise<void> {
    const tenant = await pool.query("SELECT 1 FROM tenants WHERE id = $1", [id]);
    if (!tenant.rows[0]) throw new NotFoundError("Tenant not found");
  }

  app.get("/platform/tenants/:id/branding", async (request, reply) => {
    await requirePlatformAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await requireTenant(id);
    return reply.code(200).send(await getTenantBranding(pool, id));
  });

  app.put("/platform/tenants/:id/branding", async (request, reply) => {
    const claims = await requirePlatformAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateTenantBrandingRequestSchema.parse(request.body);
    // The logo columns are owned by the logo endpoint; accepting alt text here
    // alone would violate the logo completeness constraint in the database.
    if (body.logoAlt !== undefined) {
      throw new BadRequestError(
        "Logo alt text is set by the logo endpoint (PUT /tenant/branding/logo)",
      );
    }
    await requireTenant(id);
    const current = await getTenantBranding(pool, id);
    try {
      assertBrandingContrast({
        accentColor: body.accentColor ?? current.accentColor,
        surfaceTint: body.surfaceTint ?? current.surfaceTint,
      });
    } catch (error) {
      if (error instanceof BrandingContrastError) {
        throw new BadRequestError(error.message, error.details);
      }
      throw error;
    }
    const branding = await updateTenantBranding(pool, id, claims.sub, body);
    await deps.invalidateHosts?.(await hostsForTenant(pool, id));
    request.log.info(
      { tenantId: id, actorId: claims.sub },
      "tenant branding changed",
    );
    return reply.code(200).send(branding);
  });

  app.put("/platform/tenants/:id/logo", async (request, reply) => {
    const claims = await requirePlatformAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = uploadTenantLogoRequestSchema.parse(request.body);
    await requireTenant(id);
    const branding = await uploadTenantLogo(pool, id, claims.sub, body);
    await deps.invalidateHosts?.(await hostsForTenant(pool, id));
    request.log.info({ tenantId: id, actorId: claims.sub }, "tenant logo changed");
    return reply.code(200).send(branding);
  });

  app.delete("/platform/tenants/:id/logo", async (request, reply) => {
    const claims = await requirePlatformAdmin(request);
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    await requireTenant(id);
    const branding = await deleteTenantLogo(pool, id, claims.sub);
    await deps.invalidateHosts?.(await hostsForTenant(pool, id));
    request.log.info({ tenantId: id, actorId: claims.sub }, "tenant logo changed");
    return reply.code(200).send(branding);
  });

  app.post("/platform/tenants", async (request, reply) => {
    await requirePlatformAdmin(request);

    const body = provisionTenantRequestSchema.parse(request.body);
    const domain = normalizeHost(body.domain);
    if (!domain) throw new BadRequestError("Invalid tenant domain");
    const passwordHash = await hashPassword(body.adminPassword);
    const email = body.adminEmail.trim().toLowerCase();

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const tenant = await client.query<{ id: string }>(
        "INSERT INTO tenants (slug, name) VALUES ($1, $2) RETURNING id",
        [body.slug, body.name],
      );
      const tenantId = tenant.rows[0]?.id;
      if (!tenantId) throw new Error("Tenant insert returned no row");
      await client.query(
        "INSERT INTO tenant_domains (domain, tenant_id, is_primary) VALUES ($1, $2, true)",
        [domain, tenantId],
      );
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [email, passwordHash, body.adminDisplayName],
      );
      let adminUserId = inserted.rows[0]?.id;
      if (!adminUserId) {
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM users WHERE email = $1",
          [email],
        );
        adminUserId = existing.rows[0]?.id;
        if (!adminUserId) throw new Error("User lookup failed");
      }
      await client.query(
        `INSERT INTO memberships (tenant_id, user_id, role)
         VALUES ($1, $2, 'tenant_admin')
         ON CONFLICT (tenant_id, user_id) DO NOTHING`,
        [tenantId, adminUserId],
      );
      await client.query("COMMIT");
      const response: ProvisionTenantResponse = {
        tenantId,
        slug: body.slug,
        domain,
        adminUserId,
      };
      return reply.code(201).send(response);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new ConflictError("Tenant slug or domain already exists");
      }
      throw error;
    } finally {
      client.release();
    }
  });
}
