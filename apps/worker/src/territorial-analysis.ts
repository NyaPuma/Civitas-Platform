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
import type {
  Counter,
  Gauge,
  Histogram,
  MetricsRegistry,
} from "@civitas/observability";
import type { Consumer, JetStreamClient } from "nats";
import type { WorkerLogger } from "./outbox-relay.ts";
import { publishDeadLetter, type DeadLetterMetadata } from "./nats.ts";

/** JetStream is a wake-up: the DB queue owns delivery and recovery. */
export const TERRITORIAL_MAX_DELIVERIES = 5;
export const TERRITORIAL_LEASE_SECONDS = 45;
export const TERRITORIAL_LEASE_RENEW_MS = 15_000;
export const TERRITORIAL_MAX_ATTEMPTS = 5;
export const TERRITORIAL_GLOBAL_CONCURRENCY = 4;
export const TERRITORIAL_PER_TENANT_CONCURRENCY = 1;
export const TERRITORIAL_TICK_MS = 1_000;
export const TERRITORIAL_RECOVERY_INTERVAL_MS = 30_000;
export const TERRITORIAL_RETRY_BASE_MS = 2_000;

export interface TerritorialSchedulerConfig {
  globalConcurrency: number;
  perTenantConcurrency: number;
  leaseSeconds: number;
  leaseRenewMs: number;
  maxAttempts: number;
  retryBaseMs: number;
  tickMs: number;
  recoveryIntervalMs: number;
}

const ANALYSIS_REQUESTED =
  "geospatial.territorial-assessment.analysis.requested";

const analysisEventDataSchema = z.object({
  assessmentId: z.string().uuid(),
  generation: z.number().int().positive(),
});

export interface TerritorialAnalysisMetrics {
  jobs: Counter;
  duration: Histogram;
  queueWait: Histogram;
  leaseRenewals: Counter;
  recoveries: Counter;
  retries: Counter;
  deadLetterFailures: Counter;
  queued: Gauge;
  processing: Gauge;
  activeTenants: Gauge;
  oldestQueuedSeconds: Gauge;
}

/**
 * No tenant or assessment identifiers are used as labels: they are unbounded.
 * Per-tenant activity is exposed as aggregate counts only.
 */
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
    queueWait: registry.histogram(
      "territorial_analysis_queue_wait_seconds",
      "Time from enqueue to processing start",
    ),
    leaseRenewals: registry.counter(
      "territorial_analysis_lease_renewals_total",
      "Lease renewal outcomes",
    ),
    recoveries: registry.counter(
      "territorial_analysis_recoveries_total",
      "Expired-lease recovery outcomes",
    ),
    retries: registry.counter(
      "territorial_analysis_retries_total",
      "Transient analysis failures released for retry",
    ),
    deadLetterFailures: registry.counter(
      "territorial_analysis_dead_letter_failures_total",
      "Dead-letter publications that failed and were not acked",
    ),
    queued: registry.gauge(
      "territorial_analysis_queued_jobs",
      "Assessments waiting in the scheduler queue",
    ),
    processing: registry.gauge(
      "territorial_analysis_processing_jobs",
      "Assessments with a live processing lease",
    ),
    activeTenants: registry.gauge(
      "territorial_analysis_active_tenants",
      "Tenants with at least one assessment processing",
    ),
    oldestQueuedSeconds: registry.gauge(
      "territorial_analysis_oldest_queued_seconds",
      "Age of the oldest queued assessment",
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
    | "geospatial.territorial-assessment.analysis.requested"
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

export interface TerritorialClaim {
  assessmentId: string;
  tenantId: string;
  generation: number;
  leaseToken: string;
  attempts: number;
  queuedAt: Date;
  correlationId: string;
}

export type ClaimOutcome =
  | ({ status: "claimed" } & TerritorialClaim)
  | { status: "empty" };

export interface ClaimOptions {
  owner: string;
  leaseSeconds: number;
  perTenantConcurrency: number;
}

/**
 * Fair claim from the authoritative queue. Candidate tenants are ordered by
 * active job count, then by oldest queued work, so a tenant with a large
 * backlog cannot monopolize capacity. A per-tenant advisory lock serializes
 * the concurrency re-check across worker replicas.
 */
export async function claimFairJob(
  schedulerPool: Pool,
  options: ClaimOptions,
): Promise<ClaimOutcome> {
  const client = await schedulerPool.connect();
  try {
    await client.query("BEGIN");
    const candidate = await client.query<{ tenant_id: string }>(
      `WITH active AS (
         SELECT tenant_id, count(*)::int AS active
         FROM territorial_analysis_queue
         WHERE lease_until > now()
         GROUP BY tenant_id
       )
       SELECT q.tenant_id
       FROM territorial_analysis_queue q
       LEFT JOIN active a ON a.tenant_id = q.tenant_id
       WHERE q.lease_until IS NULL AND q.next_attempt_at <= now()
         AND coalesce(a.active, 0) < $1
       GROUP BY q.tenant_id, a.active
       ORDER BY coalesce(a.active, 0) ASC, min(q.enqueued_at) ASC, q.tenant_id ASC
       LIMIT 1`,
      [options.perTenantConcurrency],
    );
    const tenantId = candidate.rows[0]?.tenant_id;
    if (!tenantId) {
      await client.query("COMMIT");
      return { status: "empty" };
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), 0)", [
      tenantId,
    ]);
    const active = await client.query<{ active: number }>(
      `SELECT count(*)::int AS active FROM territorial_analysis_queue
       WHERE tenant_id = $1 AND lease_until > now()`,
      [tenantId],
    );
    if ((active.rows[0]?.active ?? 0) >= options.perTenantConcurrency) {
      await client.query("COMMIT");
      return { status: "empty" };
    }
    const leaseToken = randomUUID();
    const claimed = await client.query<{
      assessment_id: string;
      tenant_id: string;
      generation: number;
      attempts: number;
      enqueued_at: Date;
      correlation_id: string;
    }>(
      `UPDATE territorial_analysis_queue q
       SET lease_token = $2, lease_owner = $3,
           lease_until = now() + make_interval(secs => $4),
           attempts = q.attempts + 1, updated_at = now()
       WHERE q.assessment_id = (
         SELECT assessment_id FROM territorial_analysis_queue
         WHERE tenant_id = $1 AND lease_until IS NULL
           AND next_attempt_at <= now()
         ORDER BY enqueued_at ASC, assessment_id ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING q.assessment_id, q.tenant_id, q.generation, q.attempts,
                 q.enqueued_at, q.correlation_id`,
      [tenantId, leaseToken, options.owner, options.leaseSeconds],
    );
    await client.query("COMMIT");
    const row = claimed.rows[0];
    if (!row) return { status: "empty" };
    return {
      status: "claimed",
      assessmentId: row.assessment_id,
      tenantId: row.tenant_id,
      generation: row.generation,
      leaseToken,
      attempts: row.attempts,
      queuedAt: row.enqueued_at,
      correlationId: row.correlation_id,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Extends the queue lease; false means ownership was lost. */
export async function renewQueueLease(
  schedulerPool: Pool,
  input: { assessmentId: string; leaseToken: string; leaseSeconds: number },
): Promise<boolean> {
  const result = await schedulerPool.query(
    `UPDATE territorial_analysis_queue
     SET lease_until = now() + make_interval(secs => $3), updated_at = now()
     WHERE assessment_id = $1 AND lease_token = $2`,
    [input.assessmentId, input.leaseToken, input.leaseSeconds],
  );
  return (result.rowCount ?? 0) === 1;
}

/** Clears an owned queue lease for retry (or after shutdown). */
export async function releaseQueueLease(
  schedulerPool: Pool,
  input: {
    assessmentId: string;
    leaseToken: string;
    retryInMs: number;
    error?: string;
  },
): Promise<boolean> {
  const result = await schedulerPool.query(
    `UPDATE territorial_analysis_queue
     SET lease_token = NULL, lease_owner = NULL, lease_until = NULL,
         next_attempt_at = now() + make_interval(secs => $3),
         last_error = $4, updated_at = now()
     WHERE assessment_id = $1 AND lease_token = $2`,
    [
      input.assessmentId,
      input.leaseToken,
      Math.max(0, input.retryInMs) / 1000,
      input.error?.slice(0, 500) ?? null,
    ],
  );
  return (result.rowCount ?? 0) === 1;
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
    leaseToken: string;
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
           AND analysis_lease_token = $10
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
          input.leaseToken,
        ],
      );
      const row = updated.rows[0];
      if (!row) return null;
      // The durable job is finished; remove it from the scheduler queue.
      await client.query(
        `DELETE FROM territorial_analysis_queue
         WHERE assessment_id = $1 AND lease_token = $2`,
        [input.assessmentId, input.leaseToken],
      );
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
    leaseToken: string;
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
             analysis_lease_token = NULL, analysis_lease_until = NULL,
             analysis_error = $4, version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $3
           AND analysis_status = 'processing' AND analysis_lease_token = $5`,
        [
          input.assessmentId,
          input.tenantId,
          input.generation,
          boundedErrorSummary(input.error),
          input.leaseToken,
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
    leaseToken: string;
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
         SET analysis_status = 'failed', analysis_lease_token = NULL,
             analysis_lease_until = NULL, analysis_error = $4,
             version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $3
           AND analysis_status IN ('queued', 'processing')
           AND (analysis_lease_token IS NULL OR analysis_lease_token = $5)
         RETURNING version`,
        [
          input.assessmentId,
          input.tenantId,
          input.generation,
          boundedErrorSummary(input.error),
          input.leaseToken,
        ],
      );
      const row = updated.rows[0];
      if (!row) return false;
      await client.query(
        `DELETE FROM territorial_analysis_queue
         WHERE assessment_id = $1`,
        [input.assessmentId],
      );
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

/**
 * Takes over the assessment row for this lease attempt. Expired leases from a
 * crashed worker are reclaimable; a live lease or generation mismatch yields
 * no row and the attempt is skipped.
 */
async function prepareAssessmentClaim(
  pool: Pool,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    leaseToken: string;
    leaseSeconds: number;
  },
): Promise<{ geometry: GeoJsonGeometry; version: number; queuedAt: Date } | null> {
  return withTenantTransaction(
    pool,
    systemScope(input.tenantId),
    async (client) => {
      const result = await client.query<{
        geometry: GeoJsonGeometry;
        version: number;
        analysis_queued_at: Date;
      }>(
        `UPDATE territorial_assessments
         SET analysis_status = 'processing',
             analysis_lease_token = $3,
             analysis_lease_until = now() + make_interval(secs => $4),
             analysis_started_at = coalesce(analysis_started_at, now()),
             analysis_attempts = analysis_attempts + 1,
             version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2 AND analysis_generation = $5
           AND (analysis_status = 'queued'
                OR (analysis_status = 'processing'
                    AND analysis_lease_until < now()))
         RETURNING ST_AsGeoJSON(geometry)::json AS geometry, version,
                   analysis_queued_at`,
        [
          input.assessmentId,
          input.tenantId,
          input.leaseToken,
          input.leaseSeconds,
          input.generation,
        ],
      );
      const row = result.rows[0];
      return row
        ? {
            geometry: row.geometry,
            version: row.version,
            queuedAt: row.analysis_queued_at,
          }
        : null;
    },
  );
}

export async function executeTerritorialJob(
  deps: TerritorialAnalysisDeps,
  input: TerritorialClaim & {
    correlationId: string;
    traceparent?: string;
    leaseSeconds: number;
  },
): Promise<"completed" | "skipped"> {
  const claim = await prepareAssessmentClaim(deps.geospatialPool, input);
  if (!claim) {
    deps.logger.info(
      {
        assessmentId: input.assessmentId,
        tenantId: input.tenantId,
        generation: input.generation,
      },
      "territorial analysis skipped: job no longer owned",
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
      leaseToken: input.leaseToken,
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
    publishDeadLetter: (
      subject: string,
      raw: Uint8Array,
      metadata: DeadLetterMetadata,
    ) => Promise<void>;
    onWake: () => void;
  },
  message: TerritorialMessage,
): Promise<void> {
  const decoded = decodeTerritorialEvent(message.data);
  if (!decoded.ok) {
    deps.logger.warn(
      { subject: message.subject, reason: decoded.reason },
      "invalid territorial event; dead-lettering",
    );
    try {
      await deps.publishDeadLetter(message.subject, message.data, {
        deliveryCount: message.info.deliveryCount,
        reason: decoded.reason,
      });
      message.ack();
    } catch (error) {
      // Never acknowledge what was not dead-lettered.
      deps.metrics?.deadLetterFailures.inc();
      deps.logger.error(
        { err: error, subject: message.subject },
        "dead-letter publish failed; message retained for retry",
      );
      message.nak(backoffFor(message.info.deliveryCount));
    }
    return;
  }
  // The database queue is authoritative; the durable message is only a
  // wake-up, so it is safe to acknowledge it before the job finishes.
  deps.onWake();
  message.ack();
}

function backoffFor(deliveryCount: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, deliveryCount - 1));
}

export interface TerritorialSchedulerOptions {
  schedulerPool: Pool;
  geospatialPool: Pool;
  publishRealtime: (
    tenantId: string,
    notification: RealtimeNotification,
  ) => Promise<void>;
  logger: WorkerLogger;
  metrics?: TerritorialAnalysisMetrics;
  config: TerritorialSchedulerConfig;
  owner: string;
}

export interface TerritorialSchedulerHandle {
  wake: () => void;
  start: () => void;
  stop: () => Promise<void>;
  activeCount: () => number;
}

interface ActiveJob {
  claim: TerritorialClaim;
  leaseLost: boolean;
  renewTimer: ReturnType<typeof setInterval> | null;
  promise: Promise<void>;
}

function secondsFromMs(ms: number): number {
  return Math.max(0, ms) / 1000;
}

async function renewAssessmentLease(
  pool: Pool,
  input: {
    tenantId: string;
    assessmentId: string;
    leaseToken: string;
    leaseSeconds: number;
  },
): Promise<boolean> {
  return withTenantTransaction(pool, systemScope(input.tenantId), async (client) => {
    const result = await client.query(
      `UPDATE territorial_assessments
       SET analysis_lease_until = now() + make_interval(secs => $4),
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND analysis_lease_token = $3
         AND analysis_status = 'processing'`,
      [
        input.assessmentId,
        input.tenantId,
        input.leaseToken,
        input.leaseSeconds,
      ],
    );
    return (result.rowCount ?? 0) === 1;
  });
}

async function updateQueueMetrics(
  options: TerritorialSchedulerOptions,
): Promise<void> {
  if (!options.metrics) return;
  const result = await options.schedulerPool.query<{
    queued: number;
    processing: number;
    tenants: number;
    oldest_seconds: number;
  }>(
    `SELECT count(*) FILTER (WHERE lease_until IS NULL AND next_attempt_at <= now())::int AS queued,
            count(*) FILTER (WHERE lease_until > now())::int AS processing,
            count(DISTINCT tenant_id) FILTER (WHERE lease_until > now())::int AS tenants,
            coalesce(extract(epoch FROM now() - min(enqueued_at)
              FILTER (WHERE lease_until IS NULL)), 0)::float8 AS oldest_seconds
     FROM territorial_analysis_queue`,
  );
  const row = result.rows[0];
  if (!row) return;
  options.metrics.queued.set(row.queued);
  options.metrics.processing.set(row.processing);
  options.metrics.activeTenants.set(row.tenants);
  options.metrics.oldestQueuedSeconds.set(row.oldest_seconds);
}

/**
 * DB-authoritative scheduler. Each replica claims fair work into its own
 * bounded in-memory set, renews leases while the analysis runs, recovers
 * expired leases, and relies on JetStream only as a wake-up.
 */
export function startTerritorialScheduler(
  options: TerritorialSchedulerOptions,
): TerritorialSchedulerHandle {
  const active = new Map<string, ActiveJob>();
  let stopped = false;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let recoveryTimer: ReturnType<typeof setInterval> | null = null;
  let ticking = false;
  let recovering = false;

  const renew = async (job: ActiveJob): Promise<void> => {
    if (job.leaseLost || stopped) return;
    try {
      const [queueOk, assessmentOk] = await Promise.all([
        renewQueueLease(options.schedulerPool, {
          assessmentId: job.claim.assessmentId,
          leaseToken: job.claim.leaseToken,
          leaseSeconds: options.config.leaseSeconds,
        }),
        renewAssessmentLease(options.geospatialPool, {
          tenantId: job.claim.tenantId,
          assessmentId: job.claim.assessmentId,
          leaseToken: job.claim.leaseToken,
          leaseSeconds: options.config.leaseSeconds,
        }),
      ]);
      if (!queueOk || !assessmentOk) {
        job.leaseLost = true;
        if (job.renewTimer) clearInterval(job.renewTimer);
        job.renewTimer = null;
        options.metrics?.leaseRenewals.inc({ outcome: "lost" });
        options.logger.warn(
          {
            assessmentId: job.claim.assessmentId,
            tenantId: job.claim.tenantId,
          },
          "territorial lease lost; the result will be discarded",
        );
        return;
      }
      options.metrics?.leaseRenewals.inc({ outcome: "renewed" });
    } catch (error) {
      // Transient database error: keep renewing until the lease expires.
      options.logger.warn(
        { err: error, assessmentId: job.claim.assessmentId },
        "territorial lease renewal failed",
      );
    }
  };

  const launch = (claim: TerritorialClaim): void => {
    const job: ActiveJob = {
      claim,
      leaseLost: false,
      renewTimer: null,
      promise: Promise.resolve(),
    };
    active.set(claim.assessmentId, job);
    job.promise = (async () => {
      job.renewTimer = setInterval(
        () => void renew(job),
        options.config.leaseRenewMs,
      );
      try {
        await executeTerritorialJob(options, {
          ...claim,
          leaseSeconds: options.config.leaseSeconds,
        });
      } catch (error) {
        if (job.leaseLost) return;
        try {
          if (claim.attempts >= options.config.maxAttempts) {
            await failTerritorialAnalysis(options, {
              tenantId: claim.tenantId,
              assessmentId: claim.assessmentId,
              generation: claim.generation,
              leaseToken: claim.leaseToken,
              correlationId: claim.correlationId,
              error,
            });
            options.metrics?.jobs.inc({ outcome: "failed" });
          } else {
            const backoff =
              options.config.retryBaseMs * 2 ** Math.max(0, claim.attempts - 1);
            await releaseQueueLease(options.schedulerPool, {
              assessmentId: claim.assessmentId,
              leaseToken: claim.leaseToken,
              retryInMs: backoff,
              error: boundedErrorSummary(error),
            });
            options.metrics?.retries.inc();
          }
        } catch (bookkeepingError) {
          options.logger.error(
            { err: bookkeepingError, assessmentId: claim.assessmentId },
            "territorial retry bookkeeping failed; recovery will requeue",
          );
        }
      } finally {
        if (job.renewTimer) clearInterval(job.renewTimer);
        active.delete(claim.assessmentId);
        wake();
      }
    })();
  };

  const tick = async (): Promise<void> => {
    if (stopped || ticking) return;
    ticking = true;
    try {
      while (!stopped && active.size < options.config.globalConcurrency) {
        const claim = await claimFairJob(options.schedulerPool, {
          owner: options.owner,
          leaseSeconds: options.config.leaseSeconds,
          perTenantConcurrency: options.config.perTenantConcurrency,
        });
        if (claim.status === "empty") break;
        launch(claim);
      }
      await updateQueueMetrics(options);
    } catch (error) {
      options.logger.error({ err: error }, "territorial scheduler tick failed");
    } finally {
      ticking = false;
    }
  };

  const wake = (): void => {
    void tick();
  };

  const recover = async (): Promise<void> => {
    if (stopped || recovering) return;
    recovering = true;
    try {
      await recoverExpiredLeases(options);
    } finally {
      recovering = false;
    }
  };
  return {
    wake,
    start: () => {
      tickTimer = setInterval(() => void tick(), options.config.tickMs);
      recoveryTimer = setInterval(
        () => void recover(),
        options.config.recoveryIntervalMs,
      );
      void recover();
      void tick();
    },
    stop: async () => {
      stopped = true;
      if (tickTimer) clearInterval(tickTimer);
      if (recoveryTimer) clearInterval(recoveryTimer);
      const jobs = [...active.values()];
      for (const job of jobs) {
        if (job.renewTimer) clearInterval(job.renewTimer);
        await Promise.allSettled([
          releaseQueueLease(options.schedulerPool, {
            assessmentId: job.claim.assessmentId,
            leaseToken: job.claim.leaseToken,
            retryInMs: 0,
            error: "Worker shutdown",
          }),
          releaseTerritorialAnalysis(options, {
            tenantId: job.claim.tenantId,
            assessmentId: job.claim.assessmentId,
            generation: job.claim.generation,
            leaseToken: job.claim.leaseToken,
            error: new Error("Worker shutdown"),
          }),
        ]);
      }
      await Promise.race([
        Promise.allSettled(jobs.map((job) => job.promise)),
        new Promise((resolve) => setTimeout(resolve, 5_000)),
      ]);
    },
    activeCount: () => active.size,
  };
}

async function requeueExpiredAssessment(
  options: TerritorialSchedulerOptions,
  input: {
    tenantId: string;
    assessmentId: string;
    generation: number;
    correlationId: string;
  },
): Promise<void> {
  await withTenantTransaction(
    options.geospatialPool,
    systemScope(input.tenantId),
    async (client) => {
      const updated = await client.query<{ version: number }>(
        `UPDATE territorial_assessments
         SET analysis_status = 'queued', analysis_lease_token = NULL,
             analysis_lease_until = NULL,
             analysis_error = 'Recovered after processing lease expiry',
             version = version + 1, updated_at = now()
         WHERE id = $1 AND tenant_id = $2
           AND analysis_generation = $3
           AND analysis_status = 'processing'
         RETURNING version`,
        [input.assessmentId, input.tenantId, input.generation],
      );
      const row = updated.rows[0];
      if (!row) return;
      const event = buildAnalysisEvent({
        eventType: "geospatial.territorial-assessment.analysis.requested",
        tenantId: input.tenantId,
        assessmentId: input.assessmentId,
        version: row.version,
        generation: input.generation,
        correlationId: input.correlationId,
        data: { recovered: true },
      });
      await insertOutbox(client, event);
    },
  );
}

export interface TerritorialLoopHandle {
  stop: () => Promise<void>;
}

/**
 * Wake-up consumer: validates the durable event, nudges the scheduler, and
 * acknowledges. A lost message is harmless because the queue is reconciled
 * by the scheduler tick and recovery sweep.
 */
export function startTerritorialWakeConsumer(options: {
  js: JetStreamClient;
  consumer: Consumer;
  deps: TerritorialAnalysisDeps;
  onWake: () => void;
}): TerritorialLoopHandle {
  let stopped = false;
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({
          max_messages: 4,
          expires: 2_000,
        });
        for await (const message of messages) {
          if (stopped) break;
          await handleTerritorialMessage(
            {
              ...options.deps,
              onWake: options.onWake,
              publishDeadLetter: (subject, raw, metadata) =>
                publishDeadLetter(options.js, subject, raw, metadata),
            },
            message,
          );
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error(
          { err: error },
          "territorial wake consumer fetch failed",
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

export function territorialSchedulerConfig(
  env: NodeJS.ProcessEnv = process.env,
): TerritorialSchedulerConfig {
  const int = (name: string, fallback: number): number => {
    const value = Number(env[name]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
  return {
    globalConcurrency: int(
      "TERRITORIAL_GLOBAL_CONCURRENCY",
      TERRITORIAL_GLOBAL_CONCURRENCY,
    ),
    perTenantConcurrency: int(
      "TERRITORIAL_PER_TENANT_CONCURRENCY",
      TERRITORIAL_PER_TENANT_CONCURRENCY,
    ),
    leaseSeconds: int("TERRITORIAL_LEASE_SECONDS", TERRITORIAL_LEASE_SECONDS),
    leaseRenewMs: int("TERRITORIAL_LEASE_RENEW_MS", TERRITORIAL_LEASE_RENEW_MS),
    maxAttempts: int("TERRITORIAL_MAX_ATTEMPTS", TERRITORIAL_MAX_ATTEMPTS),
    retryBaseMs: int("TERRITORIAL_RETRY_BASE_MS", TERRITORIAL_RETRY_BASE_MS),
    tickMs: int("TERRITORIAL_TICK_MS", TERRITORIAL_TICK_MS),
    recoveryIntervalMs: int(
      "TERRITORIAL_RECOVERY_INTERVAL_MS",
      TERRITORIAL_RECOVERY_INTERVAL_MS,
    ),
  };
}

/**
 * Requeues or terminally fails jobs whose processing lease expired, writing
 * the durable event required for a new delivery. Safe to run concurrently:
 * the lease-token update elects one recoverer per row.
 */
export async function recoverExpiredLeases(
  options: TerritorialSchedulerOptions,
): Promise<void> {
    const expired = await options.schedulerPool.query<{
      assessment_id: string;
      tenant_id: string;
      generation: number;
      attempts: number;
      lease_token: string;
      correlation_id: string;
    }>(
      `SELECT assessment_id, tenant_id, generation, attempts, lease_token,
              correlation_id
       FROM territorial_analysis_queue
       WHERE lease_until < now()
       ORDER BY lease_until ASC
       LIMIT 20`,
    );
    for (const row of expired.rows) {
      const terminal = row.attempts >= options.config.maxAttempts;
      const backoff = terminal
        ? 0
        : options.config.retryBaseMs * 2 ** Math.max(0, row.attempts - 1);
      const cleared = await options.schedulerPool.query(
        `UPDATE territorial_analysis_queue
         SET lease_token = NULL, lease_owner = NULL, lease_until = NULL,
             next_attempt_at = now() + make_interval(secs => $3),
             last_error = 'Processing lease expired', updated_at = now()
         WHERE assessment_id = $1 AND lease_token = $2
           AND lease_until < now()`,
        [row.assessment_id, row.lease_token, secondsFromMs(backoff)],
      );
      if ((cleared.rowCount ?? 0) !== 1) continue;
      try {
        if (terminal) {
          await failTerritorialAnalysis(options, {
            tenantId: row.tenant_id,
            assessmentId: row.assessment_id,
            generation: row.generation,
            leaseToken: row.lease_token,
            correlationId: row.correlation_id,
            error: new Error("Processing lease expired"),
          });
          options.metrics?.recoveries.inc({ outcome: "failed" });
        } else {
          await requeueExpiredAssessment(options, {
            tenantId: row.tenant_id,
            assessmentId: row.assessment_id,
            generation: row.generation,
            correlationId: row.correlation_id,
          });
          options.metrics?.recoveries.inc({ outcome: "requeued" });
        }
        options.logger.warn(
          {
            assessmentId: row.assessment_id,
            tenantId: row.tenant_id,
            generation: row.generation,
            terminal,
          },
          "recovered expired territorial lease",
        );
      } catch (error) {
        options.logger.error(
          { err: error, assessmentId: row.assessment_id },
          "territorial recovery failed; will retry",
        );
      }
    }
}
