import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Pool } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type { ImportJob } from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  NotFoundError,
  PayloadTooLargeError,
} from "@civitas/service-kit";
import { buildImportRequestedEvent } from "./events.ts";

export interface ImportConfig {
  uploadDir: string;
  maxImportBytes: number;
}

interface ImportJobRow {
  id: string;
  layer_id: string;
  status: ImportJob["status"];
  source_name: string;
  bytes: string;
  total_features: number | null;
  imported_features: number;
  rejected_features: number;
  error_summary: string | null;
  created_at: Date;
  completed_at: Date | null;
}

export function mapImportJob(row: ImportJobRow): ImportJob {
  return {
    id: row.id,
    layerId: row.layer_id,
    status: row.status,
    sourceName: row.source_name,
    bytes: Number(row.bytes),
    totalFeatures: row.total_features,
    importedFeatures: row.imported_features,
    rejectedFeatures: row.rejected_features,
    errorSummary: row.error_summary,
    createdAt: row.created_at.toISOString(),
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
  };
}

const JOB_COLUMNS = `id, layer_id, status, source_name, bytes, total_features,
                    imported_features, rejected_features, error_summary,
                    created_at, completed_at`;

export interface ImportContext extends TenantContext {
  correlationId: string;
}

/**
 * Streams the NDJSON body to a spool file (bounded by maxImportBytes, hashed
 * for provenance), then records the job and its outbox event atomically.
 */
export async function createImport(
  pool: Pool,
  context: ImportContext,
  config: ImportConfig,
  layerId: string,
  sourceName: string,
  body: Readable,
): Promise<ImportJob> {
  await withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const layer = await client.query(
        "SELECT id FROM layers WHERE id = $1 AND tenant_id = $2",
        [layerId, context.tenantId],
      );
      if (!layer.rows[0]) throw new NotFoundError("Layer not found");
    },
  );

  await mkdir(config.uploadDir, { recursive: true });
  const jobId = randomUUID();
  const spoolPath = path.join(
    config.uploadDir,
    `${context.tenantId}-${jobId}.ndjson`,
  );
  const hash = createHash("sha256");
  let bytes = 0;
  let exceeded = false;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!exceeded) {
        bytes += chunk.length;
        if (bytes > config.maxImportBytes) {
          exceeded = true;
        } else {
          hash.update(chunk);
          callback(null, chunk);
          return;
        }
      }
      // Discard the remainder instead of destroying the request stream so the
      // HTTP response can still be delivered cleanly.
      callback();
    },
  });
  await pipeline(body, meter, createWriteStream(spoolPath));
  if (exceeded) {
    await unlink(spoolPath).catch(() => undefined);
    throw new PayloadTooLargeError(
      `Import exceeds the ${config.maxImportBytes} byte limit`,
    );
  }
  const checksum = hash.digest("hex");

  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<ImportJobRow>(
        `INSERT INTO import_jobs
           (id, tenant_id, layer_id, source_name, spool_path, checksum_sha256,
            bytes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${JOB_COLUMNS}`,
        [
          jobId,
          context.tenantId,
          layerId,
          sourceName,
          spoolPath,
          checksum,
          bytes,
          context.userId,
        ],
      );
      const row = result.rows[0];
      if (!row) throw new Error("Import job insert returned no row");
      const event = buildImportRequestedEvent({
        tenantId: context.tenantId,
        actorId: context.userId,
        importJobId: row.id,
        layerId,
        correlationId: context.correlationId,
      });
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, event.eventType, event],
      );
      return mapImportJob(row);
    },
  );
}

export async function getImportJob(
  pool: Pool,
  context: TenantContext,
  jobId: string,
): Promise<ImportJob> {
  return withTenantTransaction(
    pool,
    { tenantId: context.tenantId, actorId: context.userId },
    async (client) => {
      const result = await client.query<ImportJobRow>(
        `SELECT ${JOB_COLUMNS} FROM import_jobs
         WHERE id = $1 AND tenant_id = $2`,
        [jobId, context.tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Import job not found");
      return mapImportJob(row);
    },
  );
}
