import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  CreateTerritorialAssessmentRequest,
  GeoJsonGeometry,
  RetryTerritorialAssessmentRequest,
  TerritorialAssessment,
  TerritorialAssessmentStatus,
  TerritorialAssessmentSummary,
  TerritorialCentroid,
  UpdateTerritorialAssessmentRequest,
} from "@civitas/contracts";
import { territorialAnalysisSchema } from "@civitas/contracts";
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

const SUMMARY_COLUMNS = `id, reference, title, analysis_status, analysis_error,
  status, area_m2,
  CASE WHEN analysis IS NULL THEN NULL
       ELSE jsonb_array_length(analysis->'layerIntersections') END AS layer_count,
  CASE WHEN analysis IS NULL THEN NULL
       ELSE jsonb_array_length(analysis->'riskIntersections') END AS risk_count,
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
  analysis_status: TerritorialAssessmentSummary["analysisStatus"];
  analysis_error: string | null;
  status: TerritorialAssessmentStatus | null;
  area_m2: number | null;
  layer_count: number | null;
  risk_count: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface DetailRow extends SummaryRow {
  notes: string | null;
  centroid_easting: number | null;
  centroid_northing: number | null;
  centroid_lon: number | null;
  centroid_lat: number | null;
  geometry: GeoJsonGeometry;
  analysis: unknown;
}

interface MetricsRow {
  valid: boolean;
  reason: string | null;
  geometry_type: string;
  area_m2: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function mapSummary(row: SummaryRow): TerritorialAssessmentSummary {
  return {
    id: row.id,
    reference: row.reference,
    title: row.title,
    analysisStatus: row.analysis_status,
    analysisError: row.analysis_error,
    status: row.status,
    areaM2: row.area_m2 === null ? null : round2(row.area_m2),
    areaHa: row.area_m2 === null ? null : round4(row.area_m2 / 10000),
    layerIntersectionCount: row.layer_count,
    riskIntersectionCount: row.risk_count,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapDetail(row: DetailRow): TerritorialAssessment {
  const centroid: TerritorialCentroid | null =
    row.centroid_easting === null
      ? null
      : {
          easting: round2(row.centroid_easting),
          northing: round2(row.centroid_northing!),
          lon: row.centroid_lon!,
          lat: row.centroid_lat!,
        };
  return {
    ...mapSummary(row),
    notes: row.notes,
    centroid,
    geometry: row.geometry,
    analysis:
      row.analysis === null
        ? null
        : territorialAnalysisSchema.parse(row.analysis),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/**
 * Cheap validation of the submitted polygon in PostGIS: areal type, validity
 * and a minimum metric area. The expensive overlap analysis runs in the worker.
 */
async function assertValidGeometry(
  client: PoolClient,
  geometry: GeoJsonGeometry,
): Promise<void> {
  let result;
  try {
    result = await client.query<MetricsRow>(
      `WITH input AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1::json), 4326) AS g)
       SELECT ST_IsValid(g) AS valid,
              ST_IsValidReason(g) AS reason,
              GeometryType(g) AS geometry_type,
              ST_Area(ST_Transform(g, 3763)) AS area_m2
       FROM input`,
      [JSON.stringify(geometry)],
    );
  } catch {
    throw new BadRequestError("Invalid polygon geometry");
  }
  const metrics = result.rows[0];
  if (!metrics) throw new BadRequestError("Invalid polygon geometry");
  if (
    metrics.geometry_type !== "POLYGON" &&
    metrics.geometry_type !== "MULTIPOLYGON"
  ) {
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
}

async function writeEvent(
  client: PoolClient,
  input: {
    eventType:
      | "geospatial.territorial-assessment.analysis.requested"
      | "geospatial.territorial-assessment.updated";
    context: TerritorialContext;
    assessment: { id: string; version: number };
    data: Record<string, unknown>;
  },
): Promise<void> {
  const event = buildTerritorialAssessmentEvent({
    eventType: input.eventType,
    tenantId: input.context.tenantId,
    actorId: input.context.userId,
    assessment: input.assessment,
    data: input.data,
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

/**
 * Stage A: persists the request (queued, no analysis) and the durable
 * analysis event in one tenant transaction. The worker performs the PostGIS
 * analysis. Returns the summary so the caller can answer 202.
 */
export async function createTerritorialAssessment(
  pool: Pool,
  context: TerritorialContext,
  input: CreateTerritorialAssessmentRequest,
): Promise<TerritorialAssessmentSummary> {
  const id = randomUUID();
  const reference = `TA-${new Date().getUTCFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await assertValidGeometry(client, input.geometry);
    const inserted = await client.query<SummaryRow>(
      `INSERT INTO territorial_assessments
         (id, tenant_id, reference, title, notes, geometry, analysis_status,
          created_by)
       VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_GeomFromGeoJSON($6::json), 4326),
               'queued', $7)
       RETURNING ${SUMMARY_COLUMNS}`,
      [
        id,
        context.tenantId,
        reference,
        input.title,
        input.notes ?? null,
        JSON.stringify(input.geometry),
        context.userId,
      ],
    );
    // The scheduler queue is written in the same transaction as the request,
    // so a durable job always exists for a persisted assessment.
    await client.query(
      `INSERT INTO territorial_analysis_queue
         (assessment_id, tenant_id, generation, correlation_id, enqueued_at)
       VALUES ($1, $2, 1, $3, now())`,
      [id, context.tenantId, context.correlationId],
    );
    await writeEvent(client, {
      eventType: "geospatial.territorial-assessment.analysis.requested",
      context,
      assessment: { id, version: 1 },
      data: { assessmentId: id, generation: 1 },
    });
    return mapSummary(inserted.rows[0]!);
  });
}

/** Requeues a failed analysis under a new generation. */
export async function retryTerritorialAssessment(
  pool: Pool,
  context: TerritorialContext,
  id: string,
  input: RetryTerritorialAssessmentRequest,
): Promise<TerritorialAssessmentSummary> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      analysis_status: string;
      analysis_generation: number;
      version: number;
    }>(
      `SELECT analysis_status, analysis_generation, version
       FROM territorial_assessments
       WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Territorial assessment not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError(
        "Territorial assessment was modified by another request",
      );
    }
    if (current.analysis_status !== "failed") {
      throw new ConflictError("Only a failed analysis can be retried");
    }
    const updated = await client.query<SummaryRow>(
      `UPDATE territorial_assessments
       SET analysis_status = 'queued',
           analysis_queued_at = now(),
           analysis_generation = analysis_generation + 1,
           analysis_attempts = 0,
           analysis_error = NULL,
           analysis_lease_until = NULL,
           analysis_started_at = NULL,
           analysis_completed_at = NULL,
           version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $3
       RETURNING ${SUMMARY_COLUMNS}`,
      [id, context.tenantId, input.expectedVersion],
    );
    const row = updated.rows[0];
    if (!row) {
      throw new ConflictError(
        "Territorial assessment was modified by another request",
      );
    }
    await client.query(
      `INSERT INTO territorial_analysis_queue
         (assessment_id, tenant_id, generation, correlation_id, enqueued_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (assessment_id) DO UPDATE
       SET generation = EXCLUDED.generation,
           correlation_id = EXCLUDED.correlation_id,
           enqueued_at = EXCLUDED.enqueued_at,
           lease_token = NULL, lease_owner = NULL, lease_until = NULL,
           attempts = 0, next_attempt_at = now(), last_error = NULL,
           updated_at = now()`,
      [
        id,
        context.tenantId,
        current.analysis_generation + 1,
        context.correlationId,
      ],
    );
    await writeEvent(client, {
      eventType: "geospatial.territorial-assessment.analysis.requested",
      context,
      assessment: { id, version: row.version },
      data: {
        assessmentId: id,
        generation: current.analysis_generation + 1,
      },
    });
    return mapSummary(row);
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
      status: TerritorialAssessmentStatus | null;
      analysis_status: string;
      analysis_generation: number;
      version: number;
      notes: string | null;
    }>(
      `SELECT status, analysis_status, analysis_generation, version, notes
       FROM territorial_assessments WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Territorial assessment not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError(
        "Territorial assessment was modified by another request",
      );
    }
    if (input.status !== undefined) {
      if (current.analysis_status !== "completed" || current.status === null) {
        throw new ConflictError(
          "Analysis must complete before the assessment can be reviewed",
        );
      }
      if (!ALLOWED_TRANSITIONS[current.status].includes(input.status)) {
        throw new ConflictError(
          `Cannot move a territorial assessment from ${current.status} to ${input.status}`,
        );
      }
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
      assessment: { id, version: row.version },
      data: {
        status: row.status,
        analysisStatus: row.analysis_status,
        generation: current.analysis_generation,
      },
    });
    return mapDetail(row);
  });
}
