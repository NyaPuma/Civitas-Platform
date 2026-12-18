import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateTerritorialAssessmentRequest,
  TerritorialAnalysis,
  TerritorialAssessment,
  TerritorialAssessmentStatus,
  TerritorialAssessmentSummary,
  TerritorialCentroid,
  TerritorialLayerIntersection,
  TerritorialRiskIntersection,
  UpdateTerritorialAssessmentRequest,
  GeoJsonGeometry,
} from "@civitas/contracts";
import {
  TERRITORIAL_ANALYSIS_VERSION,
  riskLevelFor,
  territorialAnalysisSchema,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";
import { buildTerritorialAssessmentEvent } from "./events.ts";

export interface TerritorialContext extends TenantContext {
  correlationId: string;
}

const SUMMARY_COLUMNS = `id, reference, title, status, area_m2,
  jsonb_array_length(analysis->'layerIntersections') AS layer_count,
  jsonb_array_length(analysis->'riskIntersections') AS risk_count,
  version, created_at, updated_at`;

const DETAIL_COLUMNS = `${SUMMARY_COLUMNS}, notes,
  centroid_easting, centroid_northing, centroid_lon, centroid_lat,
  ST_AsGeoJSON(geometry)::json AS geometry, analysis`;

const ALLOWED_TRANSITIONS: Record<
  TerritorialAssessmentStatus,
  readonly TerritorialAssessmentStatus[]
> = {
  completed: ["reviewed", "archived"],
  reviewed: ["archived"],
  archived: [],
};

interface SummaryRow {
  id: string;
  reference: string;
  title: string;
  status: TerritorialAssessmentStatus;
  area_m2: number;
  layer_count: number;
  risk_count: number;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface DetailRow extends SummaryRow {
  notes: string | null;
  centroid_easting: number;
  centroid_northing: number;
  centroid_lon: number;
  centroid_lat: number;
  geometry: GeoJsonGeometry;
  analysis: unknown;
}

interface MetricsRow {
  valid: boolean;
  reason: string | null;
  geometry_type: string;
  area_m2: number;
  easting: number;
  northing: number;
  lon: number;
  lat: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function percentOf(area: number, total: number): number {
  return Math.min(100, Math.max(0, round2((area / total) * 100)));
}

function mapSummary(row: SummaryRow): TerritorialAssessmentSummary {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    status: row.status,
    areaM2: round2(row.area_m2),
    areaHa: round4(row.area_m2 / 10000),
    layerIntersectionCount: row.layer_count,
    riskIntersectionCount: row.risk_count,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapDetail(row: DetailRow): TerritorialAssessment {
  const centroid: TerritorialCentroid = {
    easting: round2(row.centroid_easting),
    northing: round2(row.centroid_northing),
    lon: row.centroid_lon,
    lat: row.centroid_lat,
  };
  return {
    ...mapSummary(row),
    notes: row.notes,
    centroid,
    geometry: row.geometry,
    analysis: territorialAnalysisSchema.parse(row.analysis),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/**
 * Validates the polygon in PostGIS and returns metric area and centroid in
 * EPSG:3763 (official municipal projection), deriving the WGS84 centroid from
 * the projected one so both references describe the same point.
 */
async function measureGeometry(
  client: PoolClient,
  geometry: GeoJsonGeometry,
): Promise<{
  areaM2: number;
  centroid: TerritorialCentroid;
}> {
  let result;
  try {
    result = await client.query<MetricsRow>(
      `WITH input AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1::json), 4326) AS g)
       SELECT ST_IsValid(g) AS valid,
              ST_IsValidReason(g) AS reason,
              GeometryType(g) AS geometry_type,
              ST_Area(ST_Transform(g, 3763)) AS area_m2,
              ST_X(ST_Transform(ST_Centroid(ST_Transform(g, 3763)), 3763)) AS easting,
              ST_Y(ST_Transform(ST_Centroid(ST_Transform(g, 3763)), 3763)) AS northing,
              ST_X(ST_Transform(ST_Centroid(ST_Transform(g, 3763)), 4326)) AS lon,
              ST_Y(ST_Transform(ST_Centroid(ST_Transform(g, 3763)), 4326)) AS lat
       FROM input`,
      [JSON.stringify(geometry)],
    );
  } catch {
    throw new BadRequestError("Invalid polygon geometry");
  }
  const metrics = result.rows[0];
  if (!metrics) throw new BadRequestError("Invalid polygon geometry");
  if (metrics.geometry_type !== "POLYGON" && metrics.geometry_type !== "MULTIPOLYGON") {
    throw new BadRequestError(
      "Territorial assessments require a Polygon or MultiPolygon",
    );
  }
  if (!metrics.valid) {
    throw new BadRequestError(
      `Invalid polygon geometry: ${metrics.reason ?? "topology error"}`,
    );
  }
  if (!Number.isFinite(metrics.area_m2) || metrics.area_m2 < 1) {
    throw new BadRequestError("Polygon must cover at least 1 m²");
  }
  return {
    areaM2: metrics.area_m2,
    centroid: {
      easting: metrics.easting,
      northing: metrics.northing,
      lon: metrics.lon,
      lat: metrics.lat,
    },
  };
}

interface IntersectionRow {
  feature_id: string;
  layer_id: string;
  layer_slug: string;
  layer_name: string;
  layer_category: TerritorialLayerIntersection["layerCategory"];
  label: string | null;
  area_m2: number;
}

async function layerIntersections(
  client: PoolClient,
  tenantId: string,
  geometry: GeoJsonGeometry,
  totalAreaM2: number,
): Promise<TerritorialLayerIntersection[]> {
  // Imported feature geometry is not topology-checked at import time; repair
  // only bbox candidates before intersecting so one bad feature cannot fail
  // the whole analysis.
  const result = await client.query<IntersectionRow>(
    `WITH input AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($2::json), 4326) AS g),
     candidates AS MATERIALIZED (
       SELECT f.id AS feature_id, l.id AS layer_id, l.slug AS layer_slug,
              l.name AS layer_name, l.category AS layer_category,
              COALESCE(NULLIF(f.properties->>'name', ''), NULLIF(f.properties->>'label', ''), f.source_feature_id) AS label,
              CASE WHEN ST_IsValid(f.geometry) THEN f.geometry ELSE ST_MakeValid(f.geometry) END AS fg
       FROM input
       JOIN layer_features f
         ON f.tenant_id = $1 AND f.geometry && input.g
       JOIN layers l
         ON l.tenant_id = $1 AND l.id = f.layer_id
       WHERE GeometryType(f.geometry) IN ('POLYGON', 'MULTIPOLYGON')
     ),
     hits AS MATERIALIZED (
       SELECT c.*, ST_Intersection(c.fg, input.g) AS geom
       FROM candidates c CROSS JOIN input
       WHERE ST_Intersects(c.fg, input.g)
     )
     SELECT feature_id, layer_id, layer_slug, layer_name, layer_category, label,
            ROUND(ST_Area(ST_Transform(geom, 3763))::numeric, 2)::float8 AS area_m2
     FROM hits
     WHERE ST_Dimension(geom) = 2 AND NOT ST_IsEmpty(geom)
     ORDER BY area_m2 DESC, feature_id ASC
     LIMIT 200`,
    [tenantId, JSON.stringify(geometry)],
  );
  return result.rows
    .filter((row) => row.area_m2 > 0)
    .map((row) => ({
      layerId: row.layer_id,
      layerSlug: row.layer_slug,
      layerName: row.layer_name,
      layerCategory: row.layer_category,
      featureId: row.feature_id,
      label: row.label,
      areaM2: round2(row.area_m2),
      percent: percentOf(row.area_m2, totalAreaM2),
    }));
}

interface RiskIntersectionRow {
  id: string;
  name: string;
  category: TerritorialRiskIntersection["category"];
  probability: number;
  severity: number;
  exposure: number;
  area_m2: number;
}

async function riskIntersections(
  client: PoolClient,
  tenantId: string,
  geometry: GeoJsonGeometry,
  totalAreaM2: number,
): Promise<TerritorialRiskIntersection[]> {
  const result = await client.query<RiskIntersectionRow>(
    `WITH input AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($2::json), 4326) AS g),
     candidates AS MATERIALIZED (
       SELECT r.id, r.name, r.category, r.probability, r.severity, r.exposure,
              CASE WHEN ST_IsValid(r.geometry) THEN r.geometry ELSE ST_MakeValid(r.geometry) END AS fg
       FROM input
       JOIN risks r
         ON r.tenant_id = $1 AND r.geometry && input.g
       WHERE r.status <> 'archived'
         AND GeometryType(r.geometry) IN ('POLYGON', 'MULTIPOLYGON')
     ),
     hits AS MATERIALIZED (
       SELECT c.*, ST_Intersection(c.fg, input.g) AS geom
       FROM candidates c CROSS JOIN input
       WHERE ST_Intersects(c.fg, input.g)
     )
     SELECT id, name, category, probability, severity, exposure,
            ROUND(ST_Area(ST_Transform(geom, 3763))::numeric, 2)::float8 AS area_m2
     FROM hits
     WHERE ST_Dimension(geom) = 2 AND NOT ST_IsEmpty(geom)
     ORDER BY area_m2 DESC, id ASC
     LIMIT 100`,
    [tenantId, JSON.stringify(geometry)],
  );
  return result.rows
    .filter((row) => row.area_m2 > 0)
    .map((row) => ({
      riskId: row.id,
      name: row.name,
      category: row.category,
      riskLevel: riskLevelFor(row.probability, row.severity, row.exposure),
      areaM2: round2(row.area_m2),
      percent: percentOf(row.area_m2, totalAreaM2),
    }));
}

async function writeEvent(
  client: PoolClient,
  input: {
    eventType: "geospatial.territorial-assessment.created" | "geospatial.territorial-assessment.updated";
    context: TerritorialContext;
    assessment: { id: string; status: string; version: number };
  },
): Promise<void> {
  const event = buildTerritorialAssessmentEvent({
    eventType: input.eventType,
    tenantId: input.context.tenantId,
    actorId: input.context.userId,
    assessment: input.assessment,
    correlationId: input.context.correlationId,
  });
  await client.query(
    "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
    [input.context.tenantId, event.eventType, event],
  );
}

export async function listTerritorialAssessments(
  pool: Pool,
  context: TenantContext,
): Promise<TerritorialAssessmentSummary[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS} FROM territorial_assessments
       WHERE tenant_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapSummary);
  });
}

export async function getTerritorialAssessment(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<TerritorialAssessment> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<DetailRow>(
      `SELECT ${DETAIL_COLUMNS} FROM territorial_assessments
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Territorial assessment not found");
    return mapDetail(row);
  });
}

export async function createTerritorialAssessment(
  pool: Pool,
  context: TerritorialContext,
  input: CreateTerritorialAssessmentRequest,
): Promise<TerritorialAssessment> {
  const id = randomUUID();
  const reference = `TA-${new Date().getUTCFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const { areaM2, centroid } = await measureGeometry(client, input.geometry);
    const analysis: TerritorialAnalysis = territorialAnalysisSchema.parse({
      analysisVersion: TERRITORIAL_ANALYSIS_VERSION,
      layerIntersections: await layerIntersections(
        client,
        context.tenantId,
        input.geometry,
        areaM2,
      ),
      riskIntersections: await riskIntersections(
        client,
        context.tenantId,
        input.geometry,
        areaM2,
      ),
    });
    await client.query(
      `INSERT INTO territorial_assessments
         (id, tenant_id, reference, title, notes, area_m2,
          centroid_easting, centroid_northing, centroid_lon, centroid_lat,
          geometry, analysis, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               ST_SetSRID(ST_GeomFromGeoJSON($11::json), 4326), $12, $13)`,
      [
        id,
        context.tenantId,
        reference,
        input.title,
        input.notes ?? null,
        areaM2,
        centroid.easting,
        centroid.northing,
        centroid.lon,
        centroid.lat,
        JSON.stringify(input.geometry),
        analysis,
        context.userId,
      ],
    );
    await writeEvent(client, {
      eventType: "geospatial.territorial-assessment.created",
      context,
      assessment: { id, status: "completed", version: 1 },
    });
    const saved = await client.query<DetailRow>(
      `SELECT ${DETAIL_COLUMNS} FROM territorial_assessments
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    return mapDetail(saved.rows[0]!);
  });
}

export async function updateTerritorialAssessment(
  pool: Pool,
  context: TerritorialContext,
  id: string,
  input: UpdateTerritorialAssessmentRequest,
): Promise<TerritorialAssessment> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      status: TerritorialAssessmentStatus;
      version: number;
      notes: string | null;
    }>(
      "SELECT status, version, notes FROM territorial_assessments WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Territorial assessment not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError(
        "Territorial assessment was modified by another request",
      );
    }
    if (
      input.status !== undefined &&
      !ALLOWED_TRANSITIONS[current.status].includes(input.status)
    ) {
      throw new ConflictError(
        `Cannot move a territorial assessment from ${current.status} to ${input.status}`,
      );
    }
    const nextStatus = input.status ?? current.status;
    const nextNotes =
      input.notes === undefined ? current.notes : input.notes || null;
    const updated = await client.query<DetailRow>(
      `UPDATE territorial_assessments
       SET status = $3, notes = $4, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $5
       RETURNING ${DETAIL_COLUMNS}`,
      [id, context.tenantId, nextStatus, nextNotes, input.expectedVersion],
    );
    const row = updated.rows[0];
    if (!row) {
      throw new ConflictError(
        "Territorial assessment was modified by another request",
      );
    }
    await writeEvent(client, {
      eventType: "geospatial.territorial-assessment.updated",
      context,
      assessment: { id, status: row.status, version: row.version },
    });
    return mapDetail(row);
  });
}
