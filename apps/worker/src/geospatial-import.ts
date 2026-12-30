import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { Pool } from "@civitas/db";
import { withTenantTransaction, SYSTEM_ACTOR_ID } from "@civitas/db";
import {
  coordinatesValid,
  eventEnvelopeSchema,
  geoJsonFeatureSchema,
  type RealtimeNotification,
} from "@civitas/contracts";
import type { Consumer, JetStreamClient } from "nats";
import type { WorkerLogger } from "./outbox-relay.ts";
import { publishDeadLetter } from "./nats.ts";

const BATCH_SIZE = 250;
const MAX_ERRORS_KEPT = 5;

export interface ImportWorkerDeps {
  geospatialPool: Pool;
  publishRealtime: (
    tenantId: string,
    notification: RealtimeNotification,
  ) => Promise<void>;
  logger: WorkerLogger;
}

interface ImportJobRow {
  id: string;
  layer_id: string;
  status: string;
  spool_path: string;
}

interface ParsedFeature {
  geometry: string;
  properties: string;
  sourceId: string | null;
  /** True when coordinates are PT-TM06 metres (EPSG:3763), not lon/lat. */
  projected: boolean;
}

function firstCoordinatePair(coordinates: unknown): [number, number] | null {
  if (!Array.isArray(coordinates)) return null;
  const [first, second] = coordinates as unknown[];
  if (typeof first === "number" && typeof second === "number") {
    return [first, second];
  }
  return firstCoordinatePair(first);
}

function looksProjected(coordinates: unknown): boolean {
  const pair = firstCoordinatePair(coordinates);
  if (!pair) return false;
  const [x, y] = pair;
  // WGS84 lon/lat never exceed ±180/±90; PT-TM06 metres are in the tens to
  // hundreds of thousands. Anything beyond a million metres is just invalid.
  return Math.abs(x) > 1000 || Math.abs(y) > 1000;
}

function parseFeatureLine(
  line: string,
): { ok: true; feature: ParsedFeature } | { ok: false; reason: string } {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return { ok: false, reason: "invalid JSON" };
  }
  const parsed = geoJsonFeatureSchema.safeParse(json);
  if (!parsed.success) return { ok: false, reason: "invalid GeoJSON feature" };
  const projected = looksProjected(parsed.data.geometry.coordinates);
  if (
    !projected &&
    !coordinatesValid(
      parsed.data.geometry.type,
      parsed.data.geometry.coordinates,
    )
  ) {
    return { ok: false, reason: "coordinates out of range or malformed" };
  }
  if (projected) {
    const pair = firstCoordinatePair(parsed.data.geometry.coordinates);
    if (!pair || Math.abs(pair[0]) > 1_000_000 || Math.abs(pair[1]) > 1_000_000) {
      return { ok: false, reason: "projected coordinates out of range" };
    }
  }
  return {
    ok: true,
    feature: {
      geometry: JSON.stringify(parsed.data.geometry),
      properties: JSON.stringify(parsed.data.properties ?? {}),
      sourceId: parsed.data.id === undefined ? null : String(parsed.data.id),
      projected,
    },
  };
}

function tenantScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

async function insertBatch(
  pool: Pool,
  tenantId: string,
  layerId: string,
  jobId: string,
  batch: ParsedFeature[],
): Promise<{ inserted: number; rejected: number; errors: string[] }> {
  const placeholders: string[] = [];
  const values: unknown[] = [tenantId, layerId, jobId];
  batch.forEach((feature, index) => {
    const base = 3 + index * 3;
    const geomExpr = feature.projected
      ? `ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON($${base + 1}), 3763), 4326)`
      : `ST_SetSRID(ST_GeomFromGeoJSON($${base + 1}), 4326)`;
    placeholders.push(
      `($1, $2, $3, ${geomExpr}, $${base + 2}::jsonb, $${base + 3})`,
    );
    values.push(feature.geometry, feature.properties, feature.sourceId);
  });
  try {
    await withTenantTransaction(pool, tenantScope(tenantId), async (client) => {
      await client.query(
        `INSERT INTO layer_features
           (tenant_id, layer_id, import_job_id, geometry, properties, source_feature_id)
         VALUES ${placeholders.join(", ")}`,
        values,
      );
    });
    return { inserted: batch.length, rejected: 0, errors: [] };
  } catch {
    // One invalid geometry aborts the multi-row insert; retry individually so
    // a single bad feature does not reject the whole batch.
    let inserted = 0;
    const errors: string[] = [];
    for (const feature of batch) {
      try {
        await withTenantTransaction(pool, tenantScope(tenantId), async (client) => {
          await client.query(
            `INSERT INTO layer_features
               (tenant_id, layer_id, import_job_id, geometry, properties, source_feature_id)
             VALUES ($1, $2, $3, ${
               feature.projected
                 ? "ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON($4), 3763), 4326)"
                 : "ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)"
             }, $5::jsonb, $6)`,
            [
              tenantId,
              layerId,
              jobId,
              feature.geometry,
              feature.properties,
              feature.sourceId,
            ],
          );
        });
        inserted += 1;
      } catch (error) {
        errors.push(String(error).slice(0, 200));
      }
    }
    return {
      inserted,
      rejected: batch.length - inserted,
      errors,
    };
  }
}

interface ImportSummary {
  total: number;
  imported: number;
  rejected: number;
  errorSummary: string | null;
}

async function finalizeJob(
  deps: ImportWorkerDeps,
  tenantId: string,
  jobId: string,
  layerId: string,
  status: "completed" | "failed",
  summary: ImportSummary,
): Promise<void> {
  const updated = await withTenantTransaction(
    deps.geospatialPool,
    tenantScope(tenantId),
    async (client) => {
      const layer = await client.query<{ id: string; version: number }>(
        `WITH agg AS (
           SELECT count(*)::int AS cnt,
                  CASE WHEN count(DISTINCT GeometryType(geometry)) = 1
                       THEN min(GeometryType(geometry)) ELSE 'GEOMETRY' END AS gtype,
                  ST_Extent(geometry)::box3d AS ext
           FROM layer_features
           WHERE tenant_id = $1 AND layer_id = $2
         )
         UPDATE layers l
         SET feature_count = agg.cnt,
             geometry_type = agg.gtype,
             bbox_xmin = ST_XMin(agg.ext), bbox_ymin = ST_YMin(agg.ext),
             bbox_xmax = ST_XMax(agg.ext), bbox_ymax = ST_YMax(agg.ext),
             version = l.version + 1,
             updated_at = now()
         FROM agg
         WHERE l.id = $2 AND l.tenant_id = $1
         RETURNING l.id, l.version`,
        [tenantId, layerId],
      );
      await client.query(
        `UPDATE import_jobs
         SET status = $3, total_features = $4, imported_features = $5,
             rejected_features = $6, error_summary = $7, completed_at = now()
         WHERE id = $1 AND tenant_id = $2`,
        [
          jobId,
          tenantId,
          status,
          summary.total,
          summary.imported,
          summary.rejected,
          summary.errorSummary,
        ],
      );
      return layer.rows[0];
    },
  );
  if (updated && status === "completed") {
    try {
      await deps.publishRealtime(tenantId, {
        topic: "geospatial-layers",
        eventId: randomUUID(),
        eventType: "geospatial.layer.import.completed",
        schemaVersion: 1,
        resourceId: updated.id,
        resourceVersion: updated.version,
        occurredAt: new Date().toISOString(),
      });
    } catch (error) {
      deps.logger.warn(
        { err: error, layerId },
        "realtime notification failed; clients reconcile via API",
      );
    }
  }
}

/**
 * Streams one import job: validates each NDJSON feature, inserts in bounded
 * batches under tenant RLS, then updates provenance and layer aggregates.
 * Re-running the same job replaces its own features (idempotent).
 */
export async function processImportJob(
  deps: ImportWorkerDeps,
  input: { tenantId: string; importJobId: string },
  onProgress?: () => void,
): Promise<"completed" | "failed" | "skipped"> {
  const job = await withTenantTransaction(
    deps.geospatialPool,
    tenantScope(input.tenantId),
    async (client) => {
      const result = await client.query<ImportJobRow>(
        `SELECT id, layer_id, status, spool_path FROM import_jobs
         WHERE id = $1 AND tenant_id = $2
         FOR UPDATE`,
        [input.importJobId, input.tenantId],
      );
      const row = result.rows[0];
      if (!row || row.status === "completed") return row ?? null;
      await client.query(
        `UPDATE import_jobs
         SET status = 'running', started_at = coalesce(started_at, now()),
             imported_features = 0, rejected_features = 0, error_summary = NULL
         WHERE id = $1 AND tenant_id = $2`,
        [input.importJobId, input.tenantId],
      );
      await client.query(
        "DELETE FROM layer_features WHERE tenant_id = $1 AND import_job_id = $2",
        [input.tenantId, input.importJobId],
      );
      return row;
    },
  );
  if (!job) {
    deps.logger.warn({ importJobId: input.importJobId }, "import job not found");
    return "skipped";
  }
  if (job.status === "completed") return "skipped";

  let total = 0;
  let imported = 0;
  let rejected = 0;
  const errors: string[] = [];
  const recordErrors = (messages: string[]) => {
    for (const message of messages) {
      if (errors.length >= MAX_ERRORS_KEPT) return;
      errors.push(message);
    }
  };

  try {
    const lines = createInterface({
      input: createReadStream(job.spool_path, { encoding: "utf8" }),
      crlfDelay: Infinity,
    });
    let batch: ParsedFeature[] = [];
    const flush = async () => {
      if (batch.length === 0) return;
      const result = await insertBatch(
        deps.geospatialPool,
        input.tenantId,
        job.layer_id,
        input.importJobId,
        batch,
      );
      imported += result.inserted;
      rejected += result.rejected;
      recordErrors(result.errors);
      batch = [];
      onProgress?.();
    };
    for await (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      total += 1;
      const parsed = parseFeatureLine(line);
      if (!parsed.ok) {
        rejected += 1;
        recordErrors([parsed.reason]);
        continue;
      }
      batch.push(parsed.feature);
      if (batch.length >= BATCH_SIZE) await flush();
    }
    await flush();
  } catch (error) {
    deps.logger.error({ err: error, importJobId: input.importJobId }, "import failed");
    await finalizeJob(deps, input.tenantId, input.importJobId, job.layer_id, "failed", {
      total,
      imported,
      rejected,
      errorSummary: `import failed: ${String(error).slice(0, 300)}`,
    });
    return "failed";
  }

  await finalizeJob(
    deps,
    input.tenantId,
    input.importJobId,
    job.layer_id,
    "completed",
    {
      total,
      imported,
      rejected,
      errorSummary: errors.length > 0 ? errors.join(" | ") : null,
    },
  );
  deps.logger.info(
    { importJobId: input.importJobId, total, imported, rejected },
    "import completed",
  );
  return "completed";
}

const importEventDataSchema = z.object({
  importJobId: z.string().uuid(),
  layerId: z.string().uuid(),
});

export interface ImportLoopHandle {
  stop: () => Promise<void>;
}

export function startImportConsumerLoop(options: {
  js: JetStreamClient;
  consumer: Consumer;
  deps: ImportWorkerDeps;
}): ImportLoopHandle {
  let stopped = false;
  const running = (async () => {
    while (!stopped) {
      try {
        const messages = await options.consumer.fetch({
          max_messages: 1,
          expires: 2_000,
        });
        for await (const message of messages) {
          if (message.info.deliveryCount > 5) {
            try {
              await publishDeadLetter(
                options.js,
                message.subject,
                message.data,
                {
                  deliveryCount: message.info.deliveryCount,
                  reason: "import delivery limit exceeded",
                },
              );
              message.ack();
            } catch (error) {
              // Never acknowledge a message that was not dead-lettered.
              options.deps.logger.error(
                { err: error, subject: message.subject },
                "dead-letter publish failed; retrying",
              );
              message.nak(5_000);
            }
            continue;
          }
          try {
            const envelope = eventEnvelopeSchema.parse(
              JSON.parse(new TextDecoder().decode(message.data)),
            );
            if (envelope.eventType !== "geospatial.layer.import.requested") {
              message.ack();
              continue;
            }
            const data = importEventDataSchema.parse(envelope.data);
            await processImportJob(
              options.deps,
              { tenantId: envelope.tenantId, importJobId: data.importJobId },
              () => message.working(),
            );
            message.ack();
          } catch (error) {
            options.deps.logger.error(
              { err: error, subject: message.subject },
              "import event processing failed; retrying",
            );
            message.nak(2_000);
          }
        }
      } catch (error) {
        if (stopped) return;
        options.deps.logger.error({ err: error }, "import consumer fetch failed");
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
