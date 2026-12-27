import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createSupportPointRequestSchema,
  listParamsSchema,
  updateSupportPointRequestSchema,
} from "@civitas/contracts";
import {
  createSupportPoint,
  listSupportPoints,
  updateSupportPoint,
} from "../support-points.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface SupportPointRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerSupportPointRoutes(
  app: FastifyInstance,
  deps: SupportPointRouteDeps,
): void {
  app.get("/support-points", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .send(await listSupportPoints(deps.pool, context, params));
  });

  app.post("/support-points", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const body = createSupportPointRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createSupportPoint(
        deps.pool,
        { ...context, correlationId: request.id },
        body,
      ));
  });

  app.patch("/support-points/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "support-points:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateSupportPointRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await updateSupportPoint(
        deps.pool,
        { ...context, correlationId: request.id },
        id,
        body,
      ));
  });
}
