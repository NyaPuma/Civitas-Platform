import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  computeResultsRequestSchema,
  publishResultsRequestSchema,
} from "@civitas/contracts";
import {
  NotFoundError,
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import type { TenantResolver } from "@civitas/tenancy";
import { requireHostTenant } from "../host-tenant.ts";
import {
  computeResults,
  getPublicResults,
  getStoredResults,
  publishResults,
} from "../results.ts";

export interface ResultsRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
}

const idParamsSchema = z.object({ id: z.string().uuid() });

/**
 * Allocation and results publication. Computing the snapshot needs
 * `participation:manage`, publishing needs `participation:publish`, and the
 * public projection answers only for a published cycle of the host tenant.
 */
export function registerResultsRoutes(
  app: FastifyInstance,
  deps: ResultsRouteDeps,
): void {
  app.post(
    "/participation/cycles/:id/results",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:manage",
      );
      const { id } = idParamsSchema.parse(request.params);
      const body = computeResultsRequestSchema.parse(request.body);
      const { snapshot, created } = await computeResults(
        deps.pool,
        context,
        id,
        body.expectedVersion,
      );
      return reply.code(created ? 201 : 200).send(snapshot);
    },
  );

  app.get("/participation/cycles/:id/results", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await getStoredResults(deps.pool, context, id));
  });

  app.post(
    "/participation/cycles/:id/results/publish",
    async (request, reply) => {
      const context = await requirePrincipal(
        request,
        deps.verifyToken,
        "participation:publish",
      );
      const { id } = idParamsSchema.parse(request.params);
      const body = publishResultsRequestSchema.parse(request.body);
      return reply
        .code(200)
        .send(
          await publishResults(
            deps.pool,
            context,
            id,
            body.expectedVersion,
            request.id,
          ),
        );
    },
  );

  app.get(
    "/public/participation/cycles/:id/results",
    async (request, reply) => {
      const tenant = await requireHostTenant(request, deps);
      const parsed = idParamsSchema.safeParse(request.params);
      if (!parsed.success) throw new NotFoundError("Results not found");
      const results = await getPublicResults(
        deps.pool,
        tenant.tenantId,
        parsed.data.id,
      );
      return reply
        .code(200)
        .header("cache-control", "public, max-age=30")
        .send(results);
    },
  );
}
