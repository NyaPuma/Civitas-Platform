import type { FastifyInstance } from "fastify";
import type { Pool } from "@civitas/db";
import {
  authenticateBearer,
  type TokenVerifier,
} from "@civitas/service-kit";
import { updateTenantProfileRequestSchema } from "@civitas/contracts";
import { getTenantProfile, updateTenantProfile } from "../tenant-profile.ts";
import { requireTenantAdmin } from "../members.ts";
import { hostsForTenant } from "../tenant-registry.ts";

export interface TenantProfileRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  invalidateHosts?: (domains: string[]) => Promise<void>;
}

export function registerTenantProfileRoutes(
  app: FastifyInstance,
  deps: TenantProfileRouteDeps,
): void {
  app.get("/tenant/profile", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    return reply.code(200).send(await getTenantProfile(deps.pool, claims.tid));
  });

  app.put("/tenant/profile", async (request, reply) => {
    const claims = await authenticateBearer(request, deps.verifyToken);
    await requireTenantAdmin(deps.pool, claims);
    const body = updateTenantProfileRequestSchema.parse(request.body);
    const profile = await updateTenantProfile(deps.pool, claims, body);
    if (body.defaultLocale !== undefined) {
      await deps.invalidateHosts?.(await hostsForTenant(deps.pool, claims.tid));
    }
    return reply.code(200).send(profile);
  });
}
