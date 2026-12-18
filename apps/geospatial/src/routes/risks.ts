import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createRiskRequestSchema,
  updateRiskRequestSchema,
} from "@civitas/contracts";
import { createRisk, listRisks, updateRisk } from "../risks.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface RiskRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerRiskRoutes(
  app: FastifyInstance,
  deps: RiskRouteDeps,
): void {
  app.get("/risks", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "risks:read",
    );
    return reply.code(200).send({ items: await listRisks(deps.pool, context) });
  });

  app.post("/risks", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "risks:write",
    );
    const body = createRiskRequestSchema.parse(request.body);
    return reply.code(201).send(await createRisk(deps.pool, context, body));
  });

  app.patch("/risks/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "risks:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateRiskRequestSchema.parse(request.body);
    return reply.code(200).send(await updateRisk(deps.pool, context, id, body));
  });
}
