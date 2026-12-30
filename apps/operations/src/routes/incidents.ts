import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import type { TokenVerifier } from "@civitas/service-kit";
import { requirePrincipal } from "@civitas/service-kit";
import type { Storage } from "@civitas/object-storage";
import {
  assignResourceRequestSchema,
  createIncidentRequestSchema,
  listIncidentsQuerySchema,
  updateIncidentRequestSchema,
} from "@civitas/contracts";
import { listIncidentPhotos } from "../photos.ts";
import {
  assignResource,
  createIncident,
  getIncident,
  getIncidentHistory,
  listAssignments,
  listIncidents,
  removeResourceAssignment,
  updateIncident,
} from "../incidents.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });
const assignmentParamsSchema = z.object({
  id: z.string().uuid(),
  resourceId: z.string().uuid(),
});
const removeAssignmentQuerySchema = z.object({
  expectedIncidentVersion: z.coerce.number().int().positive(),
});

export interface IncidentRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  storage?: Storage;
}

export function registerIncidentRoutes(
  app: FastifyInstance,
  deps: IncidentRouteDeps,
): void {
  app.get("/incidents", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:read",
    );
    const query = listIncidentsQuerySchema.parse(request.query);
    const result = await listIncidents(
      deps.pool,
      { ...context, correlationId: request.id },
      query,
    );
    return reply.code(200).send(result);
  });

  app.get("/incidents/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    const incident = await getIncident(
      deps.pool,
      { ...context, correlationId: request.id },
      id,
    );
    return reply.code(200).send(incident);
  });

  app.get("/incidents/:id/history", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .send({ items: await getIncidentHistory(deps.pool, context, id) });
  });

  app.get("/incidents/:id/assignments", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply
      .code(200)
      .send({ items: await listAssignments(deps.pool, context, id) });
  });

  app.post("/incidents/:id/assignments", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = assignResourceRequestSchema.parse(request.body);
    return reply.code(201).send(
      await assignResource(
        deps.pool,
        { ...context, correlationId: request.id },
        id,
        body,
      ),
    );
  });

  app.delete("/incidents/:id/assignments/:resourceId", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:write",
    );
    const { id, resourceId } = assignmentParamsSchema.parse(request.params);
    const { expectedIncidentVersion } = removeAssignmentQuerySchema.parse(
      request.query,
    );
    const incident = await removeResourceAssignment(
      deps.pool,
      { ...context, correlationId: request.id },
      id,
      resourceId,
      expectedIncidentVersion,
    );
    return reply.code(200).send({ incident });
  });

  app.post("/incidents", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:write",
    );
    const body = createIncidentRequestSchema.parse(request.body);
    const incident = await createIncident(
      deps.pool,
      { ...context, correlationId: request.id },
      body,
    );
    return reply.code(201).send(incident);
  });

  app.patch("/incidents/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:write",
    );
    const { id } = idParamsSchema.parse(request.params);
    const body = updateIncidentRequestSchema.parse(request.body);
    const incident = await updateIncident(
      deps.pool,
      { ...context, correlationId: request.id },
      id,
      body,
    );
    return reply.code(200).send(incident);
  });

  app.get("/incidents/:id/photos", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "incidents:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    const items = await listIncidentPhotos(deps.pool, deps.storage, context, id);
    return reply.code(200).header("cache-control", "no-store").send({ items });
  });
}
