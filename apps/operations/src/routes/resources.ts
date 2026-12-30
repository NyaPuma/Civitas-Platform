import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  createResourceRequestSchema,
  listResourcesQuerySchema,
  updateResourceLocationRequestSchema,
  updateResourceRequestSchema,
} from "@civitas/contracts";
import {
  createResource,
  listResources,
  updateResource,
  updateResourceLocation,
} from "../resources.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });

export interface ResourceRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerResourceRoutes(
  app: FastifyInstance,
  deps: ResourceRouteDeps,
): void {
  app.get("/resources", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "resources:read",
    );
    const query = listResourcesQuerySchema.parse(request.query);
    return reply.code(200).send(await listResources(deps.pool, context, query));
  });

  app.post("/resources", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "resources:write",
    );
    const body = createResourceRequestSchema.parse(request.body);
    const resource = await createResource(
      deps.pool,
      { ...context, correlationId: request.id },
      body,
    );
    return reply.code(201).send(resource);
  });

  app.patch("/resources/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "resources:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateResourceRequestSchema.parse(request.body);
    const resource = await updateResource(
      deps.pool,
      { ...context, correlationId: request.id },
      id,
      body,
    );
    return reply.code(200).send(resource);
  });

  app.post("/resources/:id/location", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "resources:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateResourceLocationRequestSchema.parse(request.body);
    const resource = await updateResourceLocation(deps.pool, context, id, body);
    return reply.code(200).send(resource);
  });
}
