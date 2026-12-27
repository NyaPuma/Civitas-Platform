import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createEventRequestSchema,
  listParamsSchema,
  updateEventRequestSchema,
} from "@civitas/contracts";
import { createEvent, listEvents, updateEvent } from "../events.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface EventRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerEventRoutes(
  app: FastifyInstance,
  deps: EventRouteDeps,
): void {
  app.get("/events", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:read",
    );
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listEvents(deps.pool, context, params));
  });

  app.post("/events", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const body = createEventRequestSchema.parse(request.body);
    return reply.code(201).send(await createEvent(deps.pool, context, body));
  });

  app.patch("/events/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "content:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateEventRequestSchema.parse(request.body);
    return reply.code(200).send(await updateEvent(deps.pool, context, id, body));
  });
}
