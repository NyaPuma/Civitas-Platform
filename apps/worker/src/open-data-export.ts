import { Readable } from "node:stream";
import { z } from "zod";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  type Pool,
  type PoolClient,
} from "@civitas/db";
import {
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES,
  OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES,
  eventEnvelopeSchema,
  openDataCsvHeader,
  openDataDistributionFormatSchema,
  openDataExportObjectKey,
  openDataFeatureToCsvRow,
  openDataPropertyAllowlistSchema,
  projectOpenDataPublicProperties,
  type EventEnvelope,
  type OpenDataDistributionFormat,
  type OpenDataExportFailureSummary,
} from "@civitas/contracts";
import {
  uploadObject as uploadStorageObject,
  type Storage,
} from "@civitas/object-storage";
import type { Consumer, JetStreamClient, JsMsg } from "nats";
import type { WorkerLogger } from "./outbox-relay.ts";
import {
  OPEN_DATA_EXPORT_MAX_DELIVERIES,
  publishDeadLetter,
  type DeadLetterMetadata,
} from "./nats.ts";

export { openDataExportObjectKey } from "@civitas/contracts";
export { OPEN_DATA_EXPORT_MAX_DELIVERIES } from "./nats.ts";

export const OPEN_DATA_EXPORT_WORKER_BATCH_SIZE = 100;
export const OPEN_DATA_EXPORT_WORKER_MAX_FEATURES = 100_000;
export const OPEN_DATA_EXPORT_WORKER_MAX_BYTES = 100 * 1024 * 1024;

const EXPORT_EVENT_TYPE = "geospatial.open-data-export.requested";
const GEOJSON_CONTENT_TYPE = "application/geo+json";
const GEOJSON_PREFIX = '{"type":"FeatureCollection","features":[';
const GEOJSON_SUFFIX = "]}";
const MAX_BATCH_SIZE = 1000;

export interface OpenDataExportWorkerDeps {
  geospatialPool: Pool;
  storage?: Storage | null;
  logger: WorkerLogger;
  batchSize?: number;
  maxFeatures?: number;
  maxBytes?: number;
  /** Injectable for focused tests; production uses the shared uploadObject. */
  uploadObject?: typeof uploadStorageObject;
}

export interface OpenDataExportJobInput {
  tenantId: string;
  exportId: string;
  datasetId?: string;
}

export type OpenDataExportProcessResult =
  | "completed"
  | "failed"
  | "skipped";

/** @deprecated Use the nats JsMsg type directly. */
export type OpenDataExportMessage = JsMsg;

export interface OpenDataExportLoopHandle {
  stop: () => Promise<void>;
}

interface ExportJobRow {
  id: string;
  tenant_id: string;
  dataset_id: string;
  status: string;
  format: string;
}

interface ExportFeatureRow {
  id: string;
  source_feature_id: string | null;
  geometry: unknown;
  properties: Record<string, unknown>;
}

type ExportClaim =
  | { kind: "skip" }
  | {
      kind: "fail";
      datasetId: string;
      summary: OpenDataExportFailureSummary;
    }
  | {
      kind: "ready";
      datasetId: string;
      layerId: string;
      importId: string;
      allowedProperties: string[];
      format: OpenDataDistributionFormat;
    };

class OpenDataExportLimitError extends Error {}
class OpenDataExportDatabaseError extends Error {}
class OpenDataExportProcessingError extends Error {}

function systemScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

function positiveInteger(value: number, fallback: number, maximum?: number): number {
  const resolved = value === undefined ? fallback : value;
  if (
    !Number.isSafeInteger(resolved) ||
    resolved < 1 ||
    (maximum !== undefined && resolved > maximum)
  ) {
    throw new OpenDataExportProcessingError("Invalid export worker limits");
  }
  return resolved;
}

function publicFeatureId(row: {
  id: string;
  source_feature_id: string | null;
}): string {
  return row.source_feature_id ?? row.id;
}

async function latestCompletedImport(
  client: PoolClient,
  tenantId: string,
  layerId: string,
): Promise<string | null> {
  const result = await client.query<{ id: string }>(
    `SELECT id FROM import_jobs
     WHERE tenant_id = $1 AND layer_id = $2 AND status = 'completed'
     ORDER BY completed_at DESC NULLS LAST, created_at DESC, id DESC
     LIMIT 1`,
    [tenantId, layerId],
  );
  return result.rows[0]?.id ?? null;
}

/** Revalidates every identifier against tenant-scoped database rows. */
async function claimExport(
  deps: OpenDataExportWorkerDeps,
  input: OpenDataExportJobInput,
): Promise<ExportClaim> {
  return withTenantTransaction(
    deps.geospatialPool,
    systemScope(input.tenantId),
    async (client) => {
      const jobResult = await client.query<ExportJobRow>(
        `SELECT id, tenant_id, dataset_id, status, format
         FROM open_data_export_jobs
         WHERE id = $1 AND tenant_id = $2
         FOR UPDATE`,
        [input.exportId, input.tenantId],
      );
      const job = jobResult.rows[0];
      if (
        !job ||
        (input.datasetId !== undefined && job.dataset_id !== input.datasetId) ||
        job.status === "completed"
      ) {
        return { kind: "skip" };
      }

      const sourceResult = await client.query<{
        layer_id: string;
        allowed_properties: unknown;
      }>(
        `SELECT l.layer_id, d.allowed_properties
         FROM open_data_datasets d
         JOIN open_data_dataset_layers l
           ON l.tenant_id = d.tenant_id AND l.dataset_id = d.id
         WHERE d.id = $1 AND d.tenant_id = $2 AND d.status = 'published'
         FOR UPDATE OF d`,
        [job.dataset_id, input.tenantId],
      );
      const source = sourceResult.rows[0];
      if (!source) {
        return {
          kind: "fail",
          datasetId: job.dataset_id,
          summary: OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
        };
      }
      const importId = await latestCompletedImport(
        client,
        input.tenantId,
        source.layer_id,
      );
      if (!importId) {
        return {
          kind: "fail",
          datasetId: job.dataset_id,
          summary: OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
        };
      }
      let allowedProperties: string[];
      try {
        allowedProperties = openDataPropertyAllowlistSchema.parse(
          source.allowed_properties,
        );
      } catch {
        return {
          kind: "fail",
          datasetId: job.dataset_id,
          summary: OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
        };
      }
      const updated = await client.query(
        `UPDATE open_data_export_jobs
         SET status = 'running', started_at = COALESCE(started_at, now()),
             completed_at = NULL, error_summary = NULL, feature_count = NULL,
             bytes = NULL, storage_key = NULL, download_url = NULL
         WHERE id = $1 AND tenant_id = $2 AND dataset_id = $3`,
        [input.exportId, input.tenantId, job.dataset_id],
      );
      if ((updated.rowCount ?? 0) !== 1) return { kind: "skip" };
      const format = openDataDistributionFormatSchema.safeParse(job.format);
      if (!format.success) {
        return {
          kind: "fail",
          datasetId: job.dataset_id,
          summary: OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
        };
      }
      return {
        kind: "ready",
        datasetId: job.dataset_id,
        layerId: source.layer_id,
        importId,
        allowedProperties,
        format: format.data,
      };
    },
  );
}

/** Records only a generic summary and never persists the original error. */
export async function markOpenDataExportFailed(
  deps: OpenDataExportWorkerDeps,
  input: OpenDataExportJobInput & { summary: OpenDataExportFailureSummary },
): Promise<void> {
  const allowedSummaries: readonly string[] =
    OPEN_DATA_EXPORT_FAILURE_SUMMARY_VALUES;
  const summary = allowedSummaries.includes(input.summary)
    ? input.summary
    : OPEN_DATA_EXPORT_FAILURE_SUMMARIES.generic;
  const values: unknown[] = [input.exportId, input.tenantId, summary];
  const datasetPredicate =
    input.datasetId === undefined ? "" : " AND dataset_id = $4";
  if (input.datasetId !== undefined) values.push(input.datasetId);
  await withTenantTransaction(
    deps.geospatialPool,
    systemScope(input.tenantId),
    (client) =>
      client.query(
        `UPDATE open_data_export_jobs
         SET status = 'failed', error_summary = $3, completed_at = now(),
             feature_count = NULL, bytes = NULL, storage_key = NULL,
             download_url = NULL
         WHERE id = $1 AND tenant_id = $2 AND status <> 'completed'
         ${datasetPredicate}`,
        values,
      ),
  );
}

async function recordFailure(
  deps: OpenDataExportWorkerDeps,
  input: OpenDataExportJobInput,
  summary: OpenDataExportFailureSummary,
): Promise<void> {
  try {
    await markOpenDataExportFailed(deps, { ...input, summary });
  } catch (error) {
    deps.logger.error(
      { err: error, exportId: input.exportId },
      "could not record open data export failure",
    );
  }
}

async function fetchBatch(
  deps: OpenDataExportWorkerDeps,
  input: {
    tenantId: string;
    layerId: string;
    importId: string;
    lastId: string | null;
    batchSize: number;
  },
): Promise<ExportFeatureRow[]> {
  try {
    return await withTenantTransaction(
      deps.geospatialPool,
      systemScope(input.tenantId),
      async (client) => {
        const result = await client.query<ExportFeatureRow>(
          `SELECT f.id, f.source_feature_id,
                  ST_AsGeoJSON(f.geometry)::json AS geometry, f.properties
           FROM layer_features f
           WHERE f.tenant_id = $1 AND f.layer_id = $2
             AND f.import_job_id = $3
             AND ($4::uuid IS NULL OR f.id > $4::uuid)
           ORDER BY f.id
           LIMIT $5`,
          [
            input.tenantId,
            input.layerId,
            input.importId,
            input.lastId,
            input.batchSize,
          ],
        );
        return result.rows;
      },
    );
  } catch (error) {
    throw new OpenDataExportDatabaseError(String(error).slice(0, 200));
  }
}

/**
 * Processes one authoritative job. A completed job is a no-op on replay;
 * failed/queued/running jobs may be retried, with the same deterministic key
 * and a fresh bounded stream.
 */
export async function processOpenDataExportJob(
  deps: OpenDataExportWorkerDeps,
  input: OpenDataExportJobInput,
  onProgress?: () => void,
): Promise<OpenDataExportProcessResult> {
  let claim: ExportClaim;
  try {
    claim = await claimExport(deps, input);
  } catch {
    await recordFailure(
      deps,
      input,
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.database,
    );
    return "failed";
  }
  if (claim.kind === "skip") return "skipped";
  if (claim.kind === "fail") {
    await recordFailure(deps, { ...input, datasetId: claim.datasetId }, claim.summary);
    return "failed";
  }

  const storage = deps.storage ?? null;
  if (!storage) {
    await recordFailure(
      deps,
      { ...input, datasetId: claim.datasetId },
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.storage,
    );
    return "failed";
  }

  let batchSize: number;
  let maxFeatures: number;
  let maxBytes: number;
  try {
    batchSize = positiveInteger(
      deps.batchSize ?? OPEN_DATA_EXPORT_WORKER_BATCH_SIZE,
      OPEN_DATA_EXPORT_WORKER_BATCH_SIZE,
      MAX_BATCH_SIZE,
    );
    maxFeatures = positiveInteger(
      deps.maxFeatures ?? OPEN_DATA_EXPORT_WORKER_MAX_FEATURES,
      OPEN_DATA_EXPORT_WORKER_MAX_FEATURES,
    );
    maxBytes = positiveInteger(
      deps.maxBytes ?? OPEN_DATA_EXPORT_WORKER_MAX_BYTES,
      OPEN_DATA_EXPORT_WORKER_MAX_BYTES,
    );
  } catch {
    await recordFailure(
      deps,
      { ...input, datasetId: claim.datasetId },
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing,
    );
    return "failed";
  }

  const key = openDataExportObjectKey(
    input.tenantId,
    input.exportId,
    claim.format,
  );
  const isCsv = claim.format === "csv";
  const csvHeader = isCsv
    ? `${openDataCsvHeader(claim.allowedProperties)}\r\n`
    : "";
  let featureCount = 0;
  let bytes = isCsv
    ? Buffer.byteLength(csvHeader, "utf8")
    : Buffer.byteLength(GEOJSON_PREFIX, "utf8") +
      Buffer.byteLength(GEOJSON_SUFFIX, "utf8");
  let streamError: unknown = null;
  let streamCompleted = false;

  const body = Readable.from(
    (async function* (): AsyncGenerator<Buffer> {
      try {
        if (bytes > maxBytes) throw new OpenDataExportLimitError();
        if (!isCsv) yield Buffer.from(GEOJSON_PREFIX, "utf8");
        else if (csvHeader) yield Buffer.from(csvHeader, "utf8");
        let lastId: string | null = null;
        let first = true;
        while (true) {
          const rows = await fetchBatch(deps, {
            tenantId: input.tenantId,
            layerId: claim.layerId,
            importId: claim.importId,
            lastId,
            batchSize,
          });
          if (rows.length === 0) break;
          for (const row of rows) {
            if (featureCount >= maxFeatures) {
              throw new OpenDataExportLimitError();
            }
            const feature = {
              type: "Feature" as const,
              id: publicFeatureId(row),
              geometry: row.geometry,
              properties: projectOpenDataPublicProperties(
                row.properties,
                claim.allowedProperties,
              ),
            };
            const serialized = isCsv
              ? `${openDataFeatureToCsvRow(feature, claim.allowedProperties)}\r\n`
              : JSON.stringify(feature);
            const featureBytes = Buffer.byteLength(serialized, "utf8");
            const separator = isCsv || first ? 0 : 1;
            const nextBytes = bytes + featureBytes + separator;
            if (nextBytes > maxBytes) throw new OpenDataExportLimitError();
            featureCount += 1;
            bytes = nextBytes;
            lastId = row.id;
            yield Buffer.from(
              `${isCsv || first ? "" : ","}${serialized}`,
              "utf8",
            );
            first = false;
            onProgress?.();
          }
          if (rows.length < batchSize) break;
        }
        if (!isCsv) yield Buffer.from(GEOJSON_SUFFIX, "utf8");
        streamCompleted = true;
      } catch (error) {
        streamError = error;
        throw error;
      }
    })(),
  );

  try {
    await (deps.uploadObject ?? uploadStorageObject)(
      storage,
      key,
      body,
      claim.format === "csv"
        ? "text/csv; charset=utf-8"
        : claim.format === "json"
          ? "application/json"
          : GEOJSON_CONTENT_TYPE,
    );
    // A real S3 upload consumes the stream. If an alternate implementation or
    // test double resolves without reading it, drain the same bounded stream so
    // the recorded counts still describe the exact representation.
    if (!streamCompleted) {
      for await (const chunk of body) void chunk;
    }
    if (streamError) throw streamError;
  } catch (error) {
    const failure = streamError ?? error;
    const summary =
      failure instanceof OpenDataExportDatabaseError
        ? OPEN_DATA_EXPORT_FAILURE_SUMMARIES.database
        : failure instanceof OpenDataExportLimitError ||
            (streamError !== null && failure !== error)
          ? OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing
          : failure === error && streamError === null
            ? OPEN_DATA_EXPORT_FAILURE_SUMMARIES.storage
            : OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing;
    await recordFailure(
      deps,
      { ...input, datasetId: claim.datasetId },
      summary,
    );
    return "failed";
  }

  try {
    const completed = await withTenantTransaction(
      deps.geospatialPool,
      systemScope(input.tenantId),
      async (client) => {
        const result = await client.query(
          `UPDATE open_data_export_jobs
           SET status = 'completed', feature_count = $4, bytes = $5,
               storage_key = $6, error_summary = NULL, completed_at = now(),
               download_url = NULL
           WHERE id = $1 AND tenant_id = $2 AND dataset_id = $3
             AND status = 'running'
             AND EXISTS (
               SELECT 1 FROM open_data_datasets d
               WHERE d.id = $3 AND d.tenant_id = $2 AND d.status = 'published'
             )
           RETURNING id`,
          [input.exportId, input.tenantId, claim.datasetId, featureCount, bytes, key],
        );
        return result.rows[0]?.id ?? null;
      },
    );
    if (!completed) throw new OpenDataExportProcessingError();
  } catch (error) {
    await recordFailure(
      deps,
      { ...input, datasetId: claim.datasetId },
      error instanceof OpenDataExportProcessingError
        ? OPEN_DATA_EXPORT_FAILURE_SUMMARIES.processing
        : OPEN_DATA_EXPORT_FAILURE_SUMMARIES.database,
    );
    return "failed";
  }
  return "completed";
}

const exportEventDataSchema = z.object({
  datasetId: z.string().uuid(),
  exportId: z.string().uuid(),
});

export type DecodedOpenDataExportEvent =
  | {
      ok: true;
      event: EventEnvelope;
      data: z.infer<typeof exportEventDataSchema>;
    }
  | { ok: false; reason: string };

export function decodeOpenDataExportEvent(
  raw: Uint8Array,
): DecodedOpenDataExportEvent {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return { ok: false, reason: "invalid JSON" };
  }
  const envelope = eventEnvelopeSchema.safeParse(json);
  if (!envelope.success) return { ok: false, reason: "invalid envelope" };
  if (envelope.data.eventType !== EXPORT_EVENT_TYPE) {
    return { ok: false, reason: "unexpected event type" };
  }
  const data = exportEventDataSchema.safeParse(envelope.data.data);
  if (!data.success) return { ok: false, reason: "invalid event payload" };
  if (
    envelope.data.aggregate.type !== "open_data_export" ||
    envelope.data.aggregate.id !== data.data.exportId
  ) {
    return { ok: false, reason: "export aggregate mismatch" };
  }
  return { ok: true, event: envelope.data, data: data.data };
}

function backoffFor(deliveryCount: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, deliveryCount - 1));
}

export interface OpenDataExportMessageHandlerOptions {
  js: JetStreamClient;
  deps: OpenDataExportWorkerDeps;
  publishDeadLetter?: (
    subject: string,
    raw: Uint8Array,
    metadata: DeadLetterMetadata,
  ) => Promise<void>;
}

function atDeliveryBound(message: JsMsg): boolean {
  return message.info.deliveryCount >= OPEN_DATA_EXPORT_MAX_DELIVERIES;
}

async function deadLetter(
  options: OpenDataExportMessageHandlerOptions,
  message: JsMsg,
  reason: string,
): Promise<void> {
  const publish =
    options.publishDeadLetter ??
    ((subject: string, raw: Uint8Array, metadata: DeadLetterMetadata) =>
      publishDeadLetter(options.js, subject, raw, metadata));
  await publish(message.subject, message.data, {
    deliveryCount: message.info.deliveryCount,
    reason,
  });
}

/**
 * Acknowledge only after a successful dead-letter publish; otherwise retain
 * the message for bounded redelivery or recovery.
 */
async function deadLetterOrRetry(
  options: OpenDataExportMessageHandlerOptions,
  message: JsMsg,
  reason: string,
): Promise<void> {
  try {
    await deadLetter(options, message, reason);
    message.ack();
  } catch (error) {
    options.deps.logger.error(
      { err: error, subject: message.subject },
      "open data export dead-letter publish failed; retrying",
    );
    // Never acknowledge a message that was not dead-lettered. JetStream's
    // configured delivery bound controls any subsequent redelivery.
    message.nak(backoffFor(message.info.deliveryCount));
  }
}

/** Handles one delivery without acknowledging work that was not dead-lettered. */
export async function handleOpenDataExportMessage(
  options: OpenDataExportMessageHandlerOptions,
  message: JsMsg,
): Promise<void> {
  const decoded = decodeOpenDataExportEvent(message.data);
  if (!decoded.ok) {
    // Malformed events follow the same bounded retry path as processing
    // failures instead of bypassing the consumer's delivery limit.
    if (!atDeliveryBound(message)) {
      message.nak(backoffFor(message.info.deliveryCount));
      return;
    }
    await deadLetterOrRetry(options, message, decoded.reason);
    return;
  }

  const input: OpenDataExportJobInput = {
    tenantId: decoded.event.tenantId,
    exportId: decoded.data.exportId,
    datasetId: decoded.data.datasetId,
  };
  if (atDeliveryBound(message)) {
    await recordFailure(
      options.deps,
      input,
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.delivery,
    );
    await deadLetterOrRetry(
      options,
      message,
      "open data export delivery limit exceeded",
    );
    return;
  }

  try {
    message.working();
    const result = await processOpenDataExportJob(
      options.deps,
      input,
      () => message.working(),
    );
    if (result === "failed") {
      message.nak(backoffFor(message.info.deliveryCount));
    } else {
      message.ack();
    }
  } catch (error) {
    options.deps.logger.error(
      { err: error, subject: message.subject },
      "open data export event processing failed; retrying",
    );
    await recordFailure(
      options.deps,
      input,
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.database,
    );
    message.nak(backoffFor(message.info.deliveryCount));
  }
}

/** Dedicated durable consumer; the durable itself has an exact subject filter. */
export function startOpenDataExportConsumerLoop(options: {
  js: JetStreamClient;
  consumer: Consumer;
  deps: OpenDataExportWorkerDeps;
}): OpenDataExportLoopHandle {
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
          await handleOpenDataExportMessage(options, message);
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error(
          { err: error },
          "open data export consumer fetch failed",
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
