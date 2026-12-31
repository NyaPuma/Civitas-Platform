import { randomUUID } from "node:crypto";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  type Pool,
  type PoolClient,
  type QueryResult,
} from "@civitas/db";
import {
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES,
  OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES,
  buildOpenDataExportRequestedEvent,
  openDataExportJobSchema,
  openDataExportObjectKey,
  openDataFeaturesToCsv,
  openDataPublicExportSchema,
  type OpenDataDistributionFormat,
  type OpenDataExportJob,
  type OpenDataPublicExport,
} from "@civitas/contracts";
import {
  presignDownload as presignObjectDownload,
  type Storage,
} from "@civitas/object-storage";
import { AppError, NotFoundError } from "@civitas/service-kit";
import {
  latestCompletedImportId,
  projectPublicProperties,
  publicFeatureId,
  selectPublicDatasetSource,
  type PublicDatasetSource,
  type PublicOpenDataFeature,
} from "./open-data-features.ts";

export const OPEN_DATA_EXPORT_MAX_FEATURES = 100;
export const OPEN_DATA_EXPORT_MAX_BYTES = 1024 * 1024;
export const OPEN_DATA_EXPORT_SIGNED_URL_TTL_SECONDS = 300;
export const OPEN_DATA_EXPORT_PROBE_BATCH_SIZE = 100;

const GEOJSON_PREFIX = '{"type":"FeatureCollection","features":[';
const GEOJSON_SUFFIX = "]}";

export interface OpenDataExportLimits {
  maxFeatures: number;
  maxBytes: number;
}

export interface PublicGeoJSONFeatureCollection {
  type: "FeatureCollection";
  features: PublicOpenDataFeature[];
}

export type BoundedPublicOpenDataExport =
  | {
      kind: "sync";
      body: PublicGeoJSONFeatureCollection;
      format: OpenDataDistributionFormat;
      text: string;
      featureCount: number;
      bytes: number;
    }
  | { kind: "async"; reason: "features" | "bytes" };

interface ExportFeatureRow {
  id: string;
  source_feature_id: string | null;
  geometry: unknown;
  properties: Record<string, unknown>;
}

interface ExportJobRow {
  id: string;
  tenant_id: string;
  dataset_id: string;
  status: OpenDataExportJob["status"];
  format: OpenDataExportJob["format"];
  feature_count: number | null;
  bytes: string | number | null;
  error_summary: string | null;
  storage_key: string | null;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
}

export class OpenDataExportUnavailableError extends AppError {
  constructor() {
    super(
      "service_unavailable",
      503,
      "The open data export is temporarily unavailable",
    );
  }
}

function publicTenantScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

async function selectExportSource(
  client: PoolClient,
  tenantId: string,
  slug: string,
): Promise<PublicDatasetSource | null> {
  try {
    return await selectPublicDatasetSource(client, tenantId, slug);
  } catch (error) {
    if (error instanceof AppError) throw error;
    // Invalid persisted projection data is a service failure, not a client
    // validation error and never a reason to serve an empty dataset.
    throw new Error("Invalid public open data source");
  }
}

function assertLimits(limits: OpenDataExportLimits): void {
  if (
    !Number.isSafeInteger(limits.maxFeatures) ||
    limits.maxFeatures < 1 ||
    !Number.isSafeInteger(limits.maxBytes) ||
    limits.maxBytes < 1
  ) {
    throw new Error("Invalid open data export limits");
  }
}

function mapFeature(
  row: ExportFeatureRow,
  allowedProperties: readonly string[],
): PublicOpenDataFeature {
  return {
    type: "Feature",
    id: publicFeatureId(row),
    geometry: row.geometry,
    properties: projectPublicProperties(row.properties, allowedProperties),
  };
}

function syncResult(
  features: PublicOpenDataFeature[],
  format: OpenDataDistributionFormat,
  propertyNames: readonly string[],
): Extract<BoundedPublicOpenDataExport, { kind: "sync" }> {
  const body: PublicGeoJSONFeatureCollection = {
    type: "FeatureCollection",
    features,
  };
  const text =
    format === "csv"
      ? openDataFeaturesToCsv(features, propertyNames)
      : JSON.stringify(body);
  return {
    kind: "sync",
    body,
    format,
    text,
    featureCount: features.length,
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

/**
 * Reads a published dataset's latest completed import in small keyset-
 * paginated probes. There is deliberately no unbounded aggregate count: the probe
 * stops at the feature limit or as soon as the serialized byte limit is
 * exceeded, and the caller falls back to the durable asynchronous path.
 */
export async function readBoundedPublicOpenDataExport(
  pool: Pool,
  tenantId: string,
  slug: string,
  limits: OpenDataExportLimits,
  format: OpenDataDistributionFormat = "geojson",
): Promise<BoundedPublicOpenDataExport> {
  assertLimits(limits);
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client: PoolClient) => {
      const source = await selectExportSource(client, tenantId, slug);
      if (!source) throw new NotFoundError("Open data dataset not found");
      if (!source.dataset.formats.includes(format)) {
        throw new NotFoundError("Open data dataset not found");
      }
      // Lock and recheck publication so a concurrent withdrawal cannot turn
      // this bounded read into a download of a withdrawn dataset.
      const published = await client.query<{ id: string }>(
        `SELECT id FROM open_data_datasets
         WHERE id = $1 AND tenant_id = $2 AND status = 'published'
         FOR UPDATE`,
        [source.dataset.id, tenantId],
      );
      if (!published.rows[0]) {
        throw new NotFoundError("Open data dataset not found");
      }
      const importId = await latestCompletedImportId(
        client,
        tenantId,
        source.layerId,
      );
      if (!importId) return syncResult([], format, source.allowedProperties);

      const features: PublicOpenDataFeature[] = [];
      let lastId: string | null = null;
      let bytes =
        Buffer.byteLength(GEOJSON_PREFIX, "utf8") +
        Buffer.byteLength(GEOJSON_SUFFIX, "utf8");

      while (features.length <= limits.maxFeatures) {
        const remaining = limits.maxFeatures + 1 - features.length;
        const batchLimit = Math.min(
          OPEN_DATA_EXPORT_PROBE_BATCH_SIZE,
          remaining,
        );
        const batchResult: QueryResult<ExportFeatureRow> =
          await client.query<ExportFeatureRow>(
          `SELECT f.id, f.source_feature_id,
                  ST_AsGeoJSON(f.geometry)::json AS geometry, f.properties
           FROM layer_features f
           WHERE f.tenant_id = $1 AND f.layer_id = $2
             AND f.import_job_id = $3
             AND ($4::uuid IS NULL OR f.id > $4::uuid)
           ORDER BY f.id
           LIMIT $5`,
          [tenantId, source.layerId, importId, lastId, batchLimit],
        );
        if (batchResult.rows.length === 0) break;

        for (const row of batchResult.rows) {
          if (features.length >= limits.maxFeatures) {
            return { kind: "async", reason: "features" };
          }
          const feature = mapFeature(row, source.allowedProperties);
          const featureBytes = Buffer.byteLength(
            JSON.stringify(feature),
            "utf8",
          );
          const nextBytes =
            bytes + featureBytes + (features.length > 0 ? 1 : 0);
          if (nextBytes > limits.maxBytes) {
            return { kind: "async", reason: "bytes" };
          }
          features.push(feature);
          bytes = nextBytes;
          lastId = row.id;
        }
        if (batchResult.rows.length < batchLimit) break;
      }

      const sync = syncResult(features, format, source.allowedProperties);
      // The incremental probe and the final serialization must agree. Keep a
      // final guard so a future serializer change cannot bypass the byte cap.
      if (sync.bytes > limits.maxBytes) {
        return { kind: "async", reason: "bytes" };
      }
      return sync;
    },
  );
}

function nullableNumber(value: string | number | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error("Invalid export numeric column");
  }
  return parsed;
}

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function mapExportJob(row: ExportJobRow): OpenDataExportJob {
  const parsed = openDataExportJobSchema.safeParse({
    id: row.id,
    tenantId: row.tenant_id,
    datasetId: row.dataset_id,
    status: row.status,
    format: row.format,
    featureCount: nullableNumber(row.feature_count),
    bytes: nullableNumber(row.bytes),
    errorSummary: row.error_summary,
    storageKey: row.storage_key,
    // Signed URLs are generated at read time and are never persisted here.
    downloadUrl: null,
    createdAt: row.created_at.toISOString(),
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
  });
  if (!parsed.success) throw new Error("Invalid open data export job row");
  return parsed.data;
}

/** Explicit public projection; never serialize the internal job directly. */
export function toPublicOpenDataExport(
  job: OpenDataExportJob,
  downloadUrl: string | null = null,
): OpenDataPublicExport {
  const allowedSummaries: readonly string[] =
    OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES;
  const errorSummary =
    job.status === "failed"
      ? allowedSummaries.includes(job.errorSummary ?? "")
        ? (job.errorSummary as OpenDataPublicExport["errorSummary"])
        : OPEN_DATA_EXPORT_FAILURE_SUMMARIES.generic
      : null;
  const parsed = openDataPublicExportSchema.safeParse({
    id: job.id,
    status: job.status,
    format: job.format,
    featureCount: job.featureCount,
    bytes: job.bytes,
    errorSummary,
    downloadUrl,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
  });
  if (!parsed.success) throw new OpenDataExportUnavailableError();
  return parsed.data;
}

const EXPORT_JOB_COLUMNS = `id, tenant_id, dataset_id, status, format,
  feature_count, bytes, error_summary, storage_key, created_at, started_at,
  completed_at`;
const EXPORT_JOB_COLUMNS_ALIASED = `j.id, j.tenant_id, j.dataset_id, j.status,
  j.format, j.feature_count, j.bytes, j.error_summary, j.storage_key,
  j.created_at, j.started_at, j.completed_at`;

/**
 * Creates the job and its durable outbox event in one tenant transaction. The
 * dataset row is locked and rechecked so withdrawal cannot race the queue.
 */
export async function queuePublicOpenDataExport(
  pool: Pool,
  tenantId: string,
  slug: string,
  format: OpenDataDistributionFormat = "geojson",
): Promise<OpenDataExportJob> {
  const exportId = randomUUID();
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const dataset = await client.query<{ id: string }>(
        `SELECT d.id
         FROM open_data_datasets d
         JOIN open_data_dataset_layers l
           ON l.tenant_id = d.tenant_id AND l.dataset_id = d.id
         WHERE d.tenant_id = $1 AND d.slug = $2 AND d.status = 'published'
         FOR UPDATE OF d`,
        [tenantId, slug],
      );
      const datasetId = dataset.rows[0]?.id;
      if (!datasetId) throw new NotFoundError("Open data dataset not found");

      const inserted = await client.query<ExportJobRow>(
        `INSERT INTO open_data_export_jobs
           (id, tenant_id, dataset_id, status, format, created_by)
         VALUES ($1, $2, $3, 'queued', $5, $4)
         RETURNING ${EXPORT_JOB_COLUMNS}`,
        [exportId, tenantId, datasetId, SYSTEM_ACTOR_ID, format],
      );
      const row = inserted.rows[0];
      if (!row) throw new Error("Export job insert returned no row");
      const event = buildOpenDataExportRequestedEvent(
        tenantId,
        datasetId,
        exportId,
      );
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [tenantId, event.eventType, event],
      );
      return mapExportJob(row);
    },
  );
}

export interface PublicOpenDataExportStatusOptions {
  storage?: Storage | null;
  signedUrlTtlSeconds?: number;
  presignDownload?: typeof presignObjectDownload;
}

/**
 * Loads a tenant-owned export only while its dataset is published. Completed
 * responses receive a fresh short-lived signature; storage metadata and raw
 * database errors never cross the public projection boundary.
 */
export async function getPublicOpenDataExportStatus(
  pool: Pool,
  tenantId: string,
  exportId: string,
  options: PublicOpenDataExportStatusOptions = {},
): Promise<OpenDataPublicExport | null> {
  const row = await withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const result = await client.query<ExportJobRow>(
        `SELECT ${EXPORT_JOB_COLUMNS_ALIASED}
         FROM open_data_export_jobs j
         JOIN open_data_datasets d
           ON d.tenant_id = j.tenant_id AND d.id = j.dataset_id
         WHERE j.id = $1 AND j.tenant_id = $2 AND d.status = 'published'`,
        [exportId, tenantId],
      );
      return result.rows[0] ?? null;
    },
  );
  if (!row) return null;
  const job = mapExportJob(row);
  let downloadUrl: string | null = null;
  if (job.status === "completed") {
    const storage = options.storage ?? null;
    if (!storage) throw new OpenDataExportUnavailableError();
    const expectedKey = openDataExportObjectKey(tenantId, job.id, job.format);
    if (job.storageKey !== expectedKey) {
      throw new OpenDataExportUnavailableError();
    }
    const ttl =
      options.signedUrlTtlSeconds ??
      OPEN_DATA_EXPORT_SIGNED_URL_TTL_SECONDS;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 3600) {
      throw new OpenDataExportUnavailableError();
    }
    try {
      downloadUrl = await (
        options.presignDownload ?? presignObjectDownload
      )(storage, expectedKey, ttl);
    } catch {
      throw new OpenDataExportUnavailableError();
    }
  }
  return toPublicOpenDataExport(job, downloadUrl);
}
