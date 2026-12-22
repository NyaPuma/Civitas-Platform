import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  CYCLE_TRANSITION_ACTIONS,
  createBudgetCycleRequestSchema,
  updateBudgetCycleRequestSchema,
} from "@civitas/contracts";
import {
  createBudgetCycle,
  getBudgetCycle,
  listBudgetCycles,
  transitionBudgetCycle,
  updateBudgetCycle,
} from "../participation.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

const transitionRequestSchema = z.object({
  action: z.enum(CYCLE_TRANSITION_ACTIONS),
  expectedVersion: z.number().int().positive(),
});

export interface ParticipationRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerParticipationRoutes(
  app: FastifyInstance,
  deps: ParticipationRouteDeps,
): void {
  app.get("/participation/cycles", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    return reply
      .code(200)
      .send({ items: await listBudgetCycles(deps.pool, context) });
  });

  app.get("/participation/cycles/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await getBudgetCycle(deps.pool, context, id));
  });

  app.post("/participation/cycles", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const body = createBudgetCycleRequestSchema.parse(request.body);
    return reply
      .code(201)
      .send(await createBudgetCycle(deps.pool, context, body));
  });

  app.patch("/participation/cycles/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "participation:manage",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateBudgetCycleRequestSchema.parse(request.body);
    return reply
      .code(200)
      .send(await updateBudgetCycle(deps.pool, context, id, body));
  });

  app.post("/participation/cycles/:id/transition", async (request, reply) => {
    const { id } = idParamsSchema.parse(request.params);
    const body = transitionRequestSchema.parse(request.body);
    const publishes =
      body.action === "publish" || body.action === "publish_results";
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      publishes ? "participation:publish" : "participation:manage",
    );
    return reply
      .code(200)
      .send(await transitionBudgetCycle(deps.pool, context, id, body));
  });
}
