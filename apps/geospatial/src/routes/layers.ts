import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import {
  requirePrincipal,
  type TokenVerifier,
} from "@civitas/service-kit";
import {
  createLayerRequestSchema,
  viewportQuerySchema,
} from "@civitas/contracts";
import {
  createLayer,
  getLayer,
  layerTile,
  listLayers,
  viewportFeatures,
} from "../layers.ts";
import type { TileCache } from "../tile-cache.ts";
import type { TenantBulkhead } from "@civitas/service-kit";

const idParamsSchema = z.object({ id: z.string().uuid() });
const tileParamsSchema = z.object({
  id: z.string().uuid(),
  z: z.coerce.number().int(),
  x: z.coerce.number().int(),
  y: z.coerce.number().int(),
});

export interface LayerRouteDeps {
  pool: Pool;
  verifyToken: TokenVerifier;
  tileCache: TileCache;
  bulkhead: TenantBulkhead;
}

export function registerLayerRoutes(
  app: FastifyInstance,
  deps: LayerRouteDeps,
): void {
  app.get("/layers", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const items = await listLayers(deps.pool, context);
    return reply.code(200).send({ items });
  });

  app.get("/layers/:id", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    return reply.code(200).send(await getLayer(deps.pool, context, id));
  });

  app.post("/layers", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:write",
    );
    const body = createLayerRequestSchema.parse(request.body);
    return reply.code(201).send(await createLayer(deps.pool, context, body));
  });

  app.get("/layers/:id/features", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const { id } = idParamsSchema.parse(request.params);
    const query = viewportQuerySchema.parse(request.query);
    return reply
      .code(200)
      .send(
        await deps.bulkhead.run(context.tenantId, () =>
          viewportFeatures(deps.pool, context, id, query),
        ),
      );
  });

  app.get("/layers/:id/tiles/:z/:x/:y", async (request, reply) => {
    const context = await requirePrincipal(
      request,
      deps.verifyToken,
      "layers:read",
    );
    const { id, z, x, y } = tileParamsSchema.parse(request.params);
    const tile = await deps.bulkhead.run(context.tenantId, () =>
      layerTile(deps.pool, context, id, z, x, y, deps.tileCache),
    );
    return reply
      .code(200)
      .type("application/vnd.mapbox-vector-tile")
      .header("cache-control", "private, max-age=60")
      .send(tile);
  });
}
