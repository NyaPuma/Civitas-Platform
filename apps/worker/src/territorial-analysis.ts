import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Pool, PoolClient } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import {
  TERRITORIAL_ANALYSIS_VERSION,
  TERRITORIAL_LAYER_INTERSECTION_LIMIT,
  TERRITORIAL_RISK_INTERSECTION_LIMIT,
  eventEnvelopeSchema,
  riskLevelFor,
  territorialAnalysisSchema,
  type EventEnvelope,
  type GeoJsonGeometry,
  type RealtimeNotification,
  type TerritorialAnalysis,
  type TerritorialLayerIntersection,
  type TerritorialRiskIntersection,
} from "@civitas/contracts";
import type { Counter, Histogram, MetricsRegistry } from "@civitas/observability";
import type { Consumer, JetStreamClient } from "nats";
import type { WorkerLogger } from "./outbox-relay.ts";
import { publishDeadLetter } from "./nats.ts";

/** Lease must stay below the consumer ack_wait so a crash is recoverable. */
export const TERRITORIAL_ANALYSIS_LEASE_SECONDS = 45;
export const TERRITORIAL_MAX_DELIVERIES = 5;

const ANALYSIS_REQUESTED =
  "geospatial.territorial-assessment.analysis.requested";

const analysisEventDataSchema = z.object({
  assessmentId: z.string().uuid(),
  generation: z.number().int().positive(),
});

export interface TerritorialAnalysisMetrics {
  jobs: Counter;
  duration: Histogram;
}

export function createTerritorialAnalysisMetrics(
  registry: MetricsRegistry,
): TerritorialAnalysisMetrics {
  return {
    jobs: registry.counter(
      "territorial_analysis_jobs_total",
      "Territorial analysis outcomes",
    ),
    duration: registry.histogram(
      "territorial_analysis_duration_seconds",
      "Time spent analysing a territorial assessment",
    ),
  };
}

export interface TerritorialAnalysisDeps {
  geospatialPool: Pool;
  publishRealtime: (
    tenantId: string,
    notification: RealtimeNotification,
  ) => Promise<void>;
  logger: WorkerLogger;
  metrics?: TerritorialAnalysisMetrics;
}

function systemScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

/** Bounded, user-safe summary: never stack traces or infrastructure details. */
function boundedErrorSummary(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/timeout|canceling statement/i.test(message)) return "Analysis timed out";
  if (/invalid polygon|topology|geometry/i.test(message)) {
    return "The stored polygon could not be analysed";
  }
  return "Analysis failed unexpectedly";
}

function buildAnalysisEvent(input: {
  eventType:
    | "geospatial.territorial-assessment.analysis.completed"
    | "geospatial.territorial-assessment.analysis.failed";
  tenantId: string;
  assessmentId: string;
  version: number;
  generation: number;
  correlationId: string;
  traceparent?: string;
  data: Record<string, unknown>;
}): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: input.eventType,
    schemaVersion: 1,
    tenantId: input.tenantId,
    actor: { type: "service", id: SYSTEM_ACTOR_ID },
    aggregate: {
      type: "territorial_assessment",
      id: input.assessmentId,
      version: input.version,
    },
    occurredAt: new Date().toISOString(),
    correlationId: input.correlationId,
    ...(input.traceparent ? { traceparent: input.traceparent } : {}),
    data: { assessmentId: input.assessmentId, generation: input.generation, ...input.data },
  };
}

async function insertOutbox(client: PoolClient, event: EventEnvelope): Promise<void> {
  await client.query(
    "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
    [event.tenantId, event.eventType, event],
  );
}

export type ClaimOutcome =
  | { status: "claimed"; geometry: GeoJsonGeometry; version: number; queuedAt: Date }
  | { status: "skipped"; reason: "not_found" | "terminal" | "stale_generation" }
  | { status: "busy"; retryInMs: number };

/**
 * Claims the job with a row lock and a bounded lease. Expired leases from a
 * crashed worker are reclaimed; a live lease is reported as busy.
 */
export async function claimTerritorialAnalysis(
  pool: Pool,
  input: { tenantId: string; assessmentId: string; generation: number },
): Promise<ClaimOutcome> {
  return withTenantTransaction(pool, systemScope(input.tenantId), async (client) => {
    const found = await client.query<{
      analysis_status: string;
      analysis_generation: number;
      lease_remaining_ms: number | null;
    }>(
      `SELECT analysis_status, analysis_generation,
              GREATEST(0, EXTRACT(EPOCH FROM (analysis_lease_until - now())) * 1000)::int
                AS lease_remaining_ms
       FROM territorial_assessments
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [input.assessmentId, input.tenantId],
    );
    const row = found.rows[0];
    if (!row) return { status: "skipped", reason: "not_found" } as const;
    if (row.analysis_generation !== input.generation) {
      return { status: "skipped", reason: "stale_generation" } as const;
    }
    if (row.analysis_status === "completed" || row.analysis_status === "failed") {
      return { status: "skipped", reason: "terminal" } as const;
    }
    if (
      row.analysis_status === "processing" &&
      (row.lease_remaining_ms ?? 0) > 0
    ) {
      return {
        status: "busy",
        retryInMs: Math.min(row.lease_remaining_ms!, 30_000),
      } as const;
    }
    const claimed = await client.query<{
      geometry: GeoJsonGeometry;
      version: number;
      analysis_queued_at: Date;
    }>(
      `UPDATE territorial_assessments
       SET analysis_status = 'processing',
           analysis_lease_until = now() + make_interval(secs => $3),
           analysis_started_at = now(),
           analysis_attempts = analysis_attempts + 1,
           version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ST_AsGeoJSON(geometry)::json AS geometry, version,
                 analysis_queued_at`,
      [
        input.assessmentId,
        input.tenantId,
        TERRITORIAL_ANALYSIS_LEASE_SECONDS,
      ],
    );
    const claimedRow = claimed.rows[0]!;
    return {
      status: "claimed",
      geometry: claimedRow.geometry,
      version: claimedRow.version,
      queuedAt: claimedRow.analysis_queued_at,
    } as const;
  });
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

function percentOf(area: number, total: number): number {
  return Math.min(100, Math.max(0, round2((area / total) * 100)));
}

async function measureGeometry(
  client: PoolClient,
  geometry: GeoJsonGeometry,
): Promise<{
  areaM2: number;
  centroid: { easting: number; northing: number; lon: number; lat: number };
}> {
  const result = await client.query<MetricsRow>(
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
  const metrics = result.rows[0];
  if (!metrics) throw new Error("Invalid polygon geometry");
  if (
    metrics.geometry_type !== "POLYGON" &&
    metrics.geometry_type !== "MULTIPOLYGON"
  ) {
    throw new Error("Territorial assessments require a Polygon or MultiPolygon");
  }
  if (!metrics.valid) {
    throw new Error(`Invalid polygon geometry: ${metrics.reason ?? "topology error"}`);
  }
  if (!Number.isFinite(metrics.area_m2) || metrics.area_m2 < 1) {
    throw new Error("Polygon must cover at least 1 m²");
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
): Promise<{ hits: TerritorialLayerIntersection[]; truncated: boolean }> {
  // Imported feature geometry is not topology-checked at import time; repair
  // only bbox candidates before intersecting so one bad feature cannot fail
  // the whole analysis. Limit + 1 detects truncation explicitly.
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
     LIMIT ${TERRITORIAL_LAYER_INTERSECTION_LIMIT + 1}`,
    [tenantId, JSON.stringify(geometry)],
  );
  const truncated = result.rows.length > TERRITORIAL_LAYER_INTERSECTION_LIMIT;
  const rows = truncated
    ? result.rows.slice(0, TERRITORIAL_LAYER_INTERSECTION_LIMIT)
    : result.rows;
  return {
    truncated,
    hits: rows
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
      })),
  };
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
): Promise<{ hits: TerritorialRiskIntersection[]; truncated: boolean }> {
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
     LIMIT ${TERRITORIAL_RISK_INTERSECTION_LIMIT + 1}`,
    [tenantId, JSON.stringify(geometry)],
  );
  const truncated = result.rows.length > TERRITORIAL_RISK_INTERSECTION_LIMIT;
  const rows = truncated
    ? result.rows.slice(0, TERRITORIAL_RISK_INTERSECTION_LIMIT)
    : result.rows;
  return {
    truncated,
    hits: rows
      .filter((row) => row.area_m2 > 0)
      .map((row) => ({
        riskId: row.id,
        name: row.name,
        category: row.category,
        riskLevel: riskLevelFor(row.probability, row.severity, row.exposure),
        areaM2: round2(row.area_m2),
        percent: percentOf(row.area_m2, totalAreaM2),
      })),
  };
}

export interface AnalysisResult {
  areaM2: number;
  centroid: { easting: number; northing: number; lon: number; lat: number };
  analysis: TerritorialAnalysis;
}

/** The full PostGIS analysis, unchanged mathematically, inside one tenant tx. */
export async function runTerritorialAnalysis(
  pool: Pool,
  tenantId: string,
  geometry: GeoJsonGeometry,
): Promise<AnalysisResult> {
  return withTenantTransaction(pool, systemScope(tenantId), async (client) => {
    const { areaM2, centroid } = await measureGeometry(client, geometry);
    const layer = await layerIntersections(client, tenantId, geometry, areaM2);
    const risk = await riskIntersections(client, tenantId, geometry, areaM2);
    const analysis = territorialAnalysisSchema.parse({
      analysisVersion: TERRITORIAL_ANALYSIS_VERSION,
      layerIntersections: layer.hits,
      riskIntersections: risk.hits,
      limits: {
        layerLimit: TERRITORIAL_LAYER_INTERSECTION_LIMIT,
        riskLimit: TERRITORIAL_RISK_INTERSECTION_LIMIT,
        layerTruncated: layer.truncated,
        riskTruncated: risk.truncated,
      },
    });
    return { areaM2, centroid, analysis };
  });
}

/**
 * Writes the snapshot and the terminal event only if this attempt still owns
 * the job generation. A stale attempt returns null and its result is dropped.
 */
export async function completeTerritorialAnalysis(
  deps: TerritorialAnalysisDeps,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    correlationId: string;
    traceparent?: string;
    result: AnalysisResult;
  },
): Promise<{ version: number } | null> {
  return withTenantTransaction(
    deps.geospatialPool,
    systemScope(input.tenantId),
    async (client) => {
      const updated = await client.query<{
        status: string;
        version: number;
      }>(
        `UPDATE territorial_assessments
         SET area_m2 = $3, centroid_easting = $4, centroid_northing = $5,
             centroid_lon = $6, centroid_lat = $7, analysis = $8,
             analysis_status = 'completed', status = 'completed',
             analysis_error = NULL, analysis_lease_until = NULL,
             analysis_completed_at = now(), version = version + 1,
             updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $9
           AND analysis_status = 'processing'
         RETURNING status, version`,
        [
          input.assessmentId,
          input.tenantId,
          input.result.areaM2,
          input.result.centroid.easting,
          input.result.centroid.northing,
          input.result.centroid.lon,
          input.result.centroid.lat,
          input.result.analysis,
          input.generation,
        ],
      );
      const row = updated.rows[0];
      if (!row) return null;
      await insertOutbox(
        client,
        buildAnalysisEvent({
          eventType: "geospatial.territorial-assessment.analysis.completed",
          tenantId: input.tenantId,
          assessmentId: input.assessmentId,
          version: row.version,
          generation: input.generation,
          correlationId: input.correlationId,
          traceparent: input.traceparent,
          data: { analysisStatus: "completed", status: row.status },
        }),
      );
      return { version: row.version };
    },
  );
}

/** Releases a transiently failed attempt back to the queue for redelivery. */
export async function releaseTerritorialAnalysis(
  deps: TerritorialAnalysisDeps,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    error: unknown;
  },
): Promise<void> {
  await withTenantTransaction(
    deps.geospatialPool,
    systemScope(input.tenantId),
    async (client) => {
      await client.query(
        `UPDATE territorial_assessments
         SET analysis_status = 'queued', analysis_queued_at = now(),
             analysis_lease_until = NULL, analysis_error = $4,
             version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $3
           AND analysis_status = 'processing'`,
        [
          input.assessmentId,
          input.tenantId,
          input.generation,
          boundedErrorSummary(input.error),
        ],
      );
    },
  );
}

/** Terminal failure after the delivery limit; emits one durable event. */
export async function failTerritorialAnalysis(
  deps: TerritorialAnalysisDeps,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    correlationId: string;
    traceparent?: string;
    error: unknown;
  },
): Promise<boolean> {
  return withTenantTransaction(
    deps.geospatialPool,
    systemScope(input.tenantId),
    async (client) => {
      const updated = await client.query<{ version: number }>(
        `UPDATE territorial_assessments
         SET analysis_status = 'failed', analysis_lease_until = NULL,
             analysis_error = $4, version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $3
           AND analysis_status IN ('queued', 'processing')
         RETURNING version`,
        [
          input.assessmentId,
          input.tenantId,
          input.generation,
          boundedErrorSummary(input.error),
        ],
      );
      const row = updated.rows[0];
      if (!row) return false;
      await insertOutbox(
        client,
        buildAnalysisEvent({
          eventType: "geospatial.territorial-assessment.analysis.failed",
          tenantId: input.tenantId,
          assessmentId: input.assessmentId,
          version: row.version,
          generation: input.generation,
          correlationId: input.correlationId,
          traceparent: input.traceparent,
          data: {
            analysisStatus: "failed",
            errorSummary: boundedErrorSummary(input.error),
          },
        }),
      );
      return true;
    },
  );
}

async function publishProcessing(
  deps: TerritorialAnalysisDeps,
  input: {
    tenantId: string;
    assessmentId: string;
    version: number;
  },
): Promise<void> {
  await deps.publishRealtime(input.tenantId, {
    topic: "territorial",
    eventId: randomUUID(),
    eventType: "geospatial.territorial-assessment.analysis.processing",
    schemaVersion: 1,
    resourceId: input.assessmentId,
    resourceVersion: input.version,
    occurredAt: new Date().toISOString(),
  });
}

export async function processTerritorialAnalysis(
  deps: TerritorialAnalysisDeps,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    correlationId: string;
    traceparent?: string;
  },
): Promise<"completed" | "skipped" | "busy"> {
  const claim = await claimTerritorialAnalysis(deps.geospatialPool, input);
  if (claim.status === "busy") return "busy";
  if (claim.status === "skipped") {
    deps.logger.info(
      {
        assessmentId: input.assessmentId,
        tenantId: input.tenantId,
        generation: input.generation,
        reason: claim.reason,
      },
      "territorial analysis skipped",
    );
    return "skipped";
  }

  await publishProcessing(deps, {
    tenantId: input.tenantId,
    assessmentId: input.assessmentId,
    version: claim.version,
  }).catch((error: unknown) => {
    deps.logger.warn(
      { err: error, assessmentId: input.assessmentId },
      "realtime notification failed; clients reconcile via API",
    );
  });

  const startedAt = Date.now();
  try {
    const result = await runTerritorialAnalysis(
      deps.geospatialPool,
      input.tenantId,
      claim.geometry,
    );
    const saved = await completeTerritorialAnalysis(deps, {
      ...input,
      result,
    });
    const durationSeconds = (Date.now() - startedAt) / 1000;
    deps.metrics?.duration.observe(durationSeconds, {
      outcome: saved ? "completed" : "stale",
    });
    if (!saved) {
      deps.logger.warn(
        {
          assessmentId: input.assessmentId,
          tenantId: input.tenantId,
          generation: input.generation,
        },
        "stale territorial analysis result discarded",
      );
      return "skipped";
    }
    deps.metrics?.jobs.inc({ outcome: "completed" });
    deps.logger.info(
      {
        assessmentId: input.assessmentId,
        tenantId: input.tenantId,
        generation: input.generation,
        durationMs: Date.now() - startedAt,
        queueWaitMs: Math.max(0, startedAt - claim.queuedAt.getTime()),
        layerHits: result.analysis.layerIntersections.length,
        riskHits: result.analysis.riskIntersections.length,
        layerTruncated: result.analysis.limits?.layerTruncated ?? false,
        riskTruncated: result.analysis.limits?.riskTruncated ?? false,
      },
      "territorial analysis completed",
    );
    return "completed";
  } catch (error) {
    deps.logger.error(
      {
        err: error,
        assessmentId: input.assessmentId,
        tenantId: input.tenantId,
        generation: input.generation,
      },
      "territorial analysis failed",
    );
    await releaseTerritorialAnalysis(deps, {
      tenantId: input.tenantId,
      assessmentId: input.assessmentId,
      generation: input.generation,
      error,
    }).catch((releaseError: unknown) => {
      deps.logger.error(
        { err: releaseError, assessmentId: input.assessmentId },
        "failed to release territorial analysis lease",
      );
    });
    deps.metrics?.jobs.inc({ outcome: "failed" });
    throw error;
  }
}

/** Minimal surface of a JetStream message so the handler is unit-testable. */
export interface TerritorialMessage {
  subject: string;
  data: Uint8Array;
  info: { deliveryCount: number };
  ack(): void;
  nak(delay?: number): void;
  working(): void;
}

type DecodedEvent =
  | { ok: true; event: EventEnvelope; data: z.infer<typeof analysisEventDataSchema> }
  | { ok: false; reason: string };

export function decodeTerritorialEvent(data: Uint8Array): DecodedEvent {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(data));
  } catch {
    return { ok: false, reason: "invalid JSON" };
  }
  const envelope = eventEnvelopeSchema.safeParse(json);
  if (!envelope.success) return { ok: false, reason: "invalid envelope" };
  if (envelope.data.eventType !== ANALYSIS_REQUESTED) {
    return { ok: false, reason: "unexpected event type" };
  }
  const payload = analysisEventDataSchema.safeParse(envelope.data.data);
  if (!payload.success) return { ok: false, reason: "invalid event payload" };
  return { ok: true, event: envelope.data, data: payload.data };
}

export async function handleTerritorialMessage(
  deps: TerritorialAnalysisDeps & {
    publishDeadLetter: (subject: string, raw: Uint8Array) => Promise<void>;
  },
  message: TerritorialMessage,
): Promise<void> {
  const decoded = decodeTerritorialEvent(message.data);
  if (!decoded.ok) {
    deps.logger.warn(
      { subject: message.subject, reason: decoded.reason },
      "invalid territorial event; dead-lettering",
    );
    await deps
      .publishDeadLetter(message.subject, message.data)
      .catch((error: unknown) => {
        deps.logger.error(
          { err: error, subject: message.subject },
          "dead-letter publish failed",
        );
      });
    message.ack();
    return;
  }

  const { event, data } = decoded;
  if (message.info.deliveryCount > TERRITORIAL_MAX_DELIVERIES) {
    await failTerritorialAnalysis(deps, {
      tenantId: event.tenantId,
      assessmentId: data.assessmentId,
      generation: data.generation,
      correlationId: event.correlationId,
      error: new Error("Delivery attempts exhausted"),
    }).catch((error: unknown) => {
      deps.logger.error(
        { err: error, assessmentId: data.assessmentId },
        "failed to record territorial analysis failure",
      );
    });
    await deps
      .publishDeadLetter(message.subject, message.data)
      .catch((error: unknown) => {
        deps.logger.error(
          { err: error, subject: message.subject },
          "dead-letter publish failed",
        );
      });
    message.ack();
    return;
  }

  message.working();
  try {
    const outcome = await processTerritorialAnalysis(deps, {
      tenantId: event.tenantId,
      assessmentId: data.assessmentId,
      generation: data.generation,
      correlationId: event.correlationId,
      traceparent: event.traceparent,
    });
    if (outcome === "busy") {
      message.nak(30_000);
      return;
    }
    message.ack();
  } catch (error) {
    if (message.info.deliveryCount >= TERRITORIAL_MAX_DELIVERIES) {
      await failTerritorialAnalysis(deps, {
        tenantId: event.tenantId,
        assessmentId: data.assessmentId,
        generation: data.generation,
        correlationId: event.correlationId,
        traceparent: event.traceparent,
        error,
      }).catch((failure: unknown) => {
        deps.logger.error(
          { err: failure, assessmentId: data.assessmentId },
          "failed to record territorial analysis failure",
        );
      });
      await deps
        .publishDeadLetter(message.subject, message.data)
        .catch((deadLetter: unknown) => {
          deps.logger.error(
            { err: deadLetter, subject: message.subject },
            "dead-letter publish failed",
          );
        });
      message.ack();
      return;
    }
    const delay = Math.min(30_000, 1_000 * 2 ** (message.info.deliveryCount - 1));
    message.nak(delay);
  }
}

export interface TerritorialLoopHandle {
  stop: () => Promise<void>;
}

/**
 * Dedicated pull consumer loop: one message at a time bounds worker and
 * database concurrency, and JetStream redelivery provides fairness across
 * tenants without an unbounded queue consumer.
 */
export function startTerritorialAnalysisLoop(options: {
  js: JetStreamClient;
  consumer: Consumer;
  deps: TerritorialAnalysisDeps;
}): TerritorialLoopHandle {
  let stopped = false;
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({
          max_messages: 1,
          expires: 2_000,
        });
        for await (const message of messages) {
          if (stopped) break;
          await handleTerritorialMessage(
            {
              ...options.deps,
              publishDeadLetter: (subject, raw) =>
                publishDeadLetter(options.js, subject, raw),
            },
            message,
          );
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error(
          { err: error },
          "territorial consumer fetch failed",
        );
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  })();

  return {
    stop: async () => {
      stopped = true;
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
  };
}
