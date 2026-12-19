import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  authenticateBearer,
  BadRequestError,
  type TokenVerifier,
} from "@civitas/service-kit";
import { updateTenantBrandingRequestSchema, uploadTenantLogoRequestSchema } from "@civitas/contracts";
import { assertBrandingContrast, BrandingContrastError } from "../branding-contrast.ts";
import {
  deleteTenantLogo,
  getTenantBranding,
  updateTenantBranding,
  uploadTenantLogo,
} from "../tenant-branding.ts";
import { requireTenantAdmin } from "../members.ts";
import { hostsForTenant } from "../tenant-registry.ts";

export interface TenantBrandingRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  invalidateHosts?: (domains: string[]) => Promise<void>;
}

export function registerTenantBrandingRoutes(
  app: FastifyInstance,
  deps: TenantBrandingRouteDeps,
): void {
  app.get("/tenant/branding", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    return reply.code(200).send(await getTenantBranding(deps.pool, claims.tid));
  });

  app.put("/tenant/branding", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    await requireTenantAdmin(deps.pool, claims);
    const body = updateTenantBrandingRequestSchema.parse(request.body);
    // The logo columns are owned by the logo endpoint; accepting alt text here
    // alone would violate the logo completeness constraint in the database.
    if (body.logoAlt !== undefined) {
      throw new BadRequestError(
        "Logo alt text is set by the logo endpoint (PUT /tenant/branding/logo)",
      );
    }
    const current = await getTenantBranding(deps.pool, claims.tid);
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
    const branding = await updateTenantBranding(deps.pool, claims.tid, claims.sub, body);
    await deps.invalidateHosts?.(await hostsForTenant(deps.pool, claims.tid));
    return reply.code(200).send(branding);
  });

  app.put("/tenant/branding/logo", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    await requireTenantAdmin(deps.pool, claims);
    const body = uploadTenantLogoRequestSchema.parse(request.body);
    const branding = await uploadTenantLogo(deps.pool, claims.tid, claims.sub, body);
    await deps.invalidateHosts?.(await hostsForTenant(deps.pool, claims.tid));
    return reply.code(200).send(branding);
  });

  app.delete("/tenant/branding/logo", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    await requireTenantAdmin(deps.pool, claims);
    const branding = await deleteTenantLogo(deps.pool, claims.tid, claims.sub);
    await deps.invalidateHosts?.(await hostsForTenant(deps.pool, claims.tid));
    return reply.code(200).send(branding);
  });
}
