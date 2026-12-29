import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createFaqRequestSchema,
  listParamsSchema,
  updateFaqRequestSchema,
} from "@civitas/contracts";
import { createFaq, listFaqs, updateFaq } from "../faqs.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface FaqRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerFaqRoutes(app: FastifyInstance, deps: FaqRouteDeps): void {
  app.get("/faqs", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listFaqs(deps.pool, context, params));
  });

  app.post("/faqs", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:write");
    const body = createFaqRequestSchema.parse(request.body);
    return reply.code(201).send(await createFaq(deps.pool, context, body));
  });

  app.patch("/faqs/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "content:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateFaqRequestSchema.parse(request.body);
    return reply.code(200).send(await updateFaq(deps.pool, context, id, body));
  });
}
