import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { BadRequestError } from "@civitas/service-kit";
import { normalizeHost } from "@civitas/tenancy";
import type { TenantRegistry } from "../tenant-registry.ts";

const resolveQuerySchema = z.object({ host: z.string().min(1).max(300) });

export function registerInternalRoutes(
  app: FastifyInstance,
  deps: { registry: TenantRegistry },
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
    });
  });
}
