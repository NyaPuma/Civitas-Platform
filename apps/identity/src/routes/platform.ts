import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  ConflictError,
  ForbiddenError,
  BadRequestError,
  hashPassword,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  provisionTenantRequestSchema,
  type ProvisionTenantResponse,
} from "@civitas/contracts";
import { normalizeHost } from "@civitas/tenancy";
import { authenticateBearer } from "@civitas/service-kit";

export interface PlatformRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerPlatformRoutes(
  app: FastifyInstance,
  deps: PlatformRouteDeps,
): void {
  const { pool, verifyToken } = deps;

  app.post("/platform/tenants", async (request, reply) => {
    const claims = await authenticateBearer(request, verifyToken);
    const admin = await pool.query<{ is_platform_admin: boolean }>(
      "SELECT is_platform_admin FROM users WHERE id = $1 AND status = 'active'",
      [claims.sub],
    );
    if (!admin.rows[0]?.is_platform_admin) {
      throw new ForbiddenError("Platform administrator required");
    }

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
