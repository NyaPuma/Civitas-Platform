import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  createTerritorialAssessmentRequestSchema,
  retryTerritorialAssessmentRequestSchema,
  updateTerritorialAssessmentRequestSchema,
} from "@civitas/contracts";
import {
  createTerritorialAssessment,
  getTerritorialAssessment,
  listTerritorialAssessments,
  retryTerritorialAssessment,
  updateTerritorialAssessment,
} from "../territorial.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface TerritorialRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerTerritorialRoutes(
  app: FastifyInstance,
  deps: TerritorialRouteDeps,
): void {
  app.get("/territorial-assessments", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "territorial:read",
    );
    return reply
      .code(200)
      .send({ items: await listTerritorialAssessments(deps.pool, context) });
  });

  app.get("/territorial-assessments/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "territorial:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .send(await getTerritorialAssessment(deps.pool, context, id));
  });

  app.post("/territorial-assessments", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "territorial:write",
    );
    const body = createTerritorialAssessmentRequestSchema.parse(request.body);
    return reply.code(202).send(
      await createTerritorialAssessment(
        deps.pool,
        { ...context, correlationId: request.id },
        body,
      ),
    );
  });

  app.post("/territorial-assessments/:id/retry", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "territorial:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = retryTerritorialAssessmentRequestSchema.parse(request.body);
    return reply.code(202).send(
      await retryTerritorialAssessment(
        deps.pool,
        { ...context, correlationId: request.id },
        id,
        body,
      ),
    );
  });

  app.patch("/territorial-assessments/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "territorial:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateTerritorialAssessmentRequestSchema.parse(request.body);
    return reply.code(200).send(
      await updateTerritorialAssessment(
        deps.pool,
        { ...context, correlationId: request.id },
        id,
        body,
      ),
    );
  });
}
