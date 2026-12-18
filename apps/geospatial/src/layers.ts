import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateLayerRequest,
  Layer,
  ViewportQuery,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";
import { isValidTile, simplifyTolerance } from "./geo.ts";
import type { TileCache } from "./tile-cache.ts";

const LAYER_COLUMNS = `id, slug, name, category, description, geometry_type,
                       feature_count, bbox_xmin, bbox_ymin, bbox_xmax, bbox_ymax, version,
                       created_at, updated_at`;

interface LayerRow {
  id: string;
  slug: string;
  name: string;
  category: Layer["category"];
  description: string | null;
  geometry_type: string | null;
  feature_count: number;
  bbox_xmin: number | null;
  bbox_ymin: number | null;
  bbox_xmax: number | null;
  bbox_ymax: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapLayer(row: LayerRow): Layer {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    description: row.description,
    geometryType: row.geometry_type,
    featureCount: row.feature_count,
    bbox:
      row.bbox_xmin !== null && row.bbox_ymin !== null && row.bbox_xmax !== null && row.bbox_ymax !== null
        ? { xmin: row.bbox_xmin, ymin: row.bbox_ymin, xmax: row.bbox_xmax, ymax: row.bbox_ymax }
        : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listLayers(
  pool: Pool,
  context: TenantContext,
): Promise<Layer[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<LayerRow>(
      `SELECT ${LAYER_COLUMNS} FROM layers
       WHERE tenant_id = $1
       ORDER BY updated_at DESC, id DESC
       LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapLayer);
  });
}

export async function getLayer(
  pool: Pool,
  context: TenantContext,
  layerId: string,
): Promise<Layer> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<LayerRow>(
      `SELECT ${LAYER_COLUMNS} FROM layers WHERE id = $1 AND tenant_id = $2`,
      [layerId, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Layer not found");
    return mapLayer(row);
  });
}

export async function createLayer(
  pool: Pool,
  context: TenantContext,
  input: CreateLayerRequest,
): Promise<Layer> {
  try {
    return await withTenantTransaction(
      pool,
      tenantScope(context),
      async (client) => {
        const result = await client.query<LayerRow>(
          `INSERT INTO layers (tenant_id, slug, name, category, description, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING ${LAYER_COLUMNS}`,
          [
            context.tenantId,
            input.slug,
            input.name,
            input.category,
            input.description ?? null,
            context.userId,
          ],
        );
        const row = result.rows[0];
        if (!row) throw new Error("Layer insert returned no row");
        return mapLayer(row);
      },
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      throw new ConflictError("A layer with this slug already exists");
    }
    throw error;
  }
}

export interface ViewportFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id: string;
    geometry: unknown;
    properties: Record<string, unknown>;
  }>;
  truncated: boolean;
}

export async function viewportFeatures(
  pool: Pool,
  context: TenantContext,
  layerId: string,
  query: ViewportQuery,
): Promise<ViewportFeatureCollection> {
  const [minLon, minLat, maxLon, maxLat] = query.bbox;
  const tolerance = simplifyTolerance(query.zoom, (minLat + maxLat) / 2);
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const layer = await client.query(
      "SELECT id FROM layers WHERE id = $1 AND tenant_id = $2",
      [layerId, context.tenantId],
    );
    if (!layer.rows[0]) throw new NotFoundError("Layer not found");
    const result = await client.query<{
      id: string;
      geometry: unknown;
      properties: Record<string, unknown>;
    }>(
      `SELECT id,
              ST_AsGeoJSON(
                CASE WHEN $5::double precision > 0
                     THEN ST_SimplifyPreserveTopology(geometry, $5)
                     ELSE geometry END
              )::json AS geometry,
              properties
       FROM layer_features
       WHERE tenant_id = $1
         AND layer_id = $2
         AND geometry && ST_MakeEnvelope($3, $4, $6, $7, 4326)
       ORDER BY id
       LIMIT $8`,
      [
        context.tenantId,
        layerId,
        minLon,
        minLat,
        tolerance,
        maxLon,
        maxLat,
        query.limit + 1,
      ],
    );
    const rows = result.rows.slice(0, query.limit);
    return {
      type: "FeatureCollection",
      features: rows.map((row) => ({
        type: "Feature",
        id: row.id,
        geometry: row.geometry,
        properties: row.properties,
      })),
      truncated: result.rows.length > query.limit,
    };
  });
}

export async function layerTile(
  pool: Pool,
  context: TenantContext,
  layerId: string,
  z: number,
  x: number,
  y: number,
  cache: TileCache,
): Promise<Buffer> {
  if (!isValidTile(z, x, y)) throw new NotFoundError("Tile not found");
  // Layer version is part of the cache key: an import bumps it and old tiles
  // become unreachable without explicit invalidation.
  const version = await withTenantTransaction(
    pool,
    tenantScope(context),
    async (client) => {
      const layer = await client.query<{ version: number }>(
        "SELECT version FROM layers WHERE id = $1 AND tenant_id = $2",
        [layerId, context.tenantId],
      );
      const row = layer.rows[0];
      if (!row) throw new NotFoundError("Layer not found");
      return row.version;
    },
  );
  const cacheKey = `t:${context.tenantId}:tile:${layerId}:${z}:${x}:${y}:v${version}`;
  return cache.get(cacheKey, () =>
    withTenantTransaction(pool, tenantScope(context), async (client) => {
      const result = await client.query<{ mvt: Buffer }>(
        `WITH bounds AS (SELECT ST_TileEnvelope($3, $4, $5) AS geom)
         SELECT COALESCE(ST_AsMVT(t.*, 'layer', 4096, 'geom'), ''::bytea) AS mvt
         FROM (
           SELECT ST_AsMVTGeom(
                    ST_Transform(f.geometry, 3857),
                    bounds.geom, 4096, 64, true
                  ) AS geom,
                  f.id::text AS id
           FROM layer_features f, bounds
           WHERE f.tenant_id = $1
             AND f.layer_id = $2
             AND f.geometry && ST_Transform(bounds.geom, 4326)
           LIMIT 20000
         ) t`,
        [context.tenantId, layerId, z, x, y],
      );
      return result.rows[0]?.mvt ?? Buffer.alloc(0);
    }),
  );
}
