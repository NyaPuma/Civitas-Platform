import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { requirePrincipal, type TokenVerifier } from "@civitas/service-kit";
import {
  coverageQuerySchema,
  createBarrierRequestSchema,
  updateBarrierRequestSchema,
  createLandParcelRequestSchema,
  createToponymRequestSchema,
  listParamsSchema,
  updateLandParcelRequestSchema,
  updateToponymRequestSchema,
} from "@civitas/contracts";
import {
  createToponym,
  listToponyms,
  updateToponym,
} from "../toponymy.ts";
import {
  createLandParcel,
  listLandParcels,
  updateLandParcel,
} from "../parcels.ts";
import { getCoverage } from "../coverage.ts";
import {
  createBarrier,
  listBarriers,
  updateBarrier,
} from "../barriers.ts";

const idParamsSchema = z.object({ id: z.string().uuid() });
const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
});

export interface TerritoryRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
}

export function registerTerritoryRoutes(
  app: FastifyInstance,
  deps: TerritoryRouteDeps,
): void {
  app.get("/toponyms", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:read");
    const params = listParamsSchema.parse(request.query);
    const { q } = searchQuerySchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listToponyms(deps.pool, context, params, q));
  });

  app.post("/toponyms", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const body = createToponymRequestSchema.parse(request.body);
    return reply.code(201).send(await createToponym(deps.pool, context, body));
  });

  app.patch("/toponyms/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateToponymRequestSchema.parse(request.body);
    return reply.code(200).send(await updateToponym(deps.pool, context, id, body));
  });

  app.get("/land-parcels", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listLandParcels(deps.pool, context, params));
  });

  app.post("/land-parcels", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const body = createLandParcelRequestSchema.parse(request.body);
    return reply.code(201).send(await createLandParcel(deps.pool, context, body));
  });

  app.patch("/land-parcels/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateLandParcelRequestSchema.parse(request.body);
    return reply.code(200).send(await updateLandParcel(deps.pool, context, id, body));
  });

  app.get("/accessibility-barriers", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:read");
    const params = listParamsSchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await listBarriers(deps.pool, context, params));
  });

  app.post("/accessibility-barriers", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const body = createBarrierRequestSchema.parse(request.body);
    return reply.code(201).send(await createBarrier(deps.pool, context, body));
  });

  app.patch("/accessibility-barriers/:id", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:write");
    const { id } = idParamsSchema.parse(request.params);
    const body = updateBarrierRequestSchema.parse(request.body);
    return reply.code(200).send(await updateBarrier(deps.pool, context, id, body));
  });

  app.get("/coverage", async (request, reply) => {
    const context = await requirePrincipal(request, deps.verifyToken, "layers:read");
    const point = coverageQuerySchema.parse(request.query);
    return reply
      .code(200)
      .header("cache-control", "no-store")
      .send(await getCoverage(deps.pool, context.tenantId, point));
  });
}
