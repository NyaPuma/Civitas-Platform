import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Readable } from "node:stream";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPool,
  runMigrations,
  withTenantTransaction,
  type Pool,
} from "@civitas/db";
import {
  OPEN_DATA_EXPORT_FAILURE_SUMMARIES,
  buildOpenDataExportRequestedEvent,
  openDataExportObjectKey,
  type EventEnvelope,
} from "@civitas/contracts";
import type { Storage } from "@civitas/object-storage";
import type { JetStreamClient, JsMsg } from "nats";
import {
  OPEN_DATA_EXPORT_MAX_DELIVERIES,
  handleOpenDataExportMessage,
  processOpenDataExportJob,
} from "../../src/open-data-export.ts";
import { makeOpenDataExportMessage } from "../open-data-export-message.ts";

const geospatialUrl = process.env.TEST_GEOSPATIAL_DATABASE_URL;
const geospatialMigrationUrl = process.env.TEST_GEOSPATIAL_MIGRATION_URL;
const enabled = Boolean(geospatialUrl && geospatialMigrationUrl);
const logger = { info: () => {}, warn: () => {}, error: () => {} };
const storage = {} as Storage;

async function bodyText(body: Readable | Buffer): Promise<string> {
  if (Buffer.isBuffer(body)) return body.toString("utf8");
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

describe.skipIf(!enabled)("open data export worker", () => {
  let pool: Pool;

  beforeAll(async () => {
    await runMigrations({
      connectionString: geospatialMigrationUrl!,
      migrationsDir: path.resolve(
        import.meta.dirname,
        "../../../geospatial/migrations",
      ),
    });
    pool = createPool({
      connectionString: geospatialUrl!,
      applicationName: "test-open-data-export-worker",
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const client = new pg.Client({ connectionString: geospatialMigrationUrl });
    await client.connect();
    try {
      await client.query(
        "TRUNCATE TABLE open_data_export_jobs, open_data_dataset_layers, open_data_datasets, import_jobs, layer_features, layers, outbox CASCADE",
      );
    } finally {
      await client.end();
    }
  });

  interface Fixture {
    tenantId: string;
    userId: string;
    layerId: string;
    datasetId: string;
    exportId: string;
    importId: string;
  }

  async function seedFixture(
    imports: Array<{
      completedAt: string;
      features: Array<Record<string, unknown>>;
    }> = [{ completedAt: "2026-01-01T00:00:00.000Z", features: [{ name: "One" }] }],
  ): Promise<Fixture> {
    const tenantId = randomUUID();
    const userId = randomUUID();
    const exportId = randomUUID();
    return withTenantTransaction(
      pool,
      { tenantId, actorId: userId },
      async (client) => {
        const layer = await client.query<{ id: string }>(
          `INSERT INTO layers (tenant_id, slug, name, created_by)
           VALUES ($1, 'roads', 'Roads', $2) RETURNING id`,
          [tenantId, userId],
        );
        const layerId = layer.rows[0]!.id;
        const dataset = await client.query<{ id: string }>(
          `INSERT INTO open_data_datasets
             (tenant_id, slug, title, licence, update_frequency,
              allowed_properties, status, created_by)
           VALUES ($1, 'roads', 'Roads', 'CC0-1.0', 'weekly',
                   $2::jsonb, 'published', $3) RETURNING id`,
          [tenantId, JSON.stringify(["name"]), userId],
        );
        const datasetId = dataset.rows[0]!.id;
        await client.query(
          `INSERT INTO open_data_dataset_layers (tenant_id, dataset_id, layer_id)
           VALUES ($1, $2, $3)`,
          [tenantId, datasetId, layerId],
        );
        let latestImportId = "";
        for (const [index, importFixture] of imports.entries()) {
          const imported = await client.query<{ id: string }>(
            `INSERT INTO import_jobs
               (tenant_id, layer_id, source_name, spool_path, checksum_sha256,
                bytes, created_by, status, completed_at)
             VALUES ($1, $2, 'fixture', '/dev/null', 'checksum', 0, $3,
                     'completed', $4::timestamptz) RETURNING id`,
            [tenantId, layerId, userId, importFixture.completedAt],
          );
          const importId = imported.rows[0]!.id;
          latestImportId = importId;
          for (const [featureIndex, properties] of importFixture.features.entries()) {
            await client.query(
              `INSERT INTO layer_features
                 (tenant_id, layer_id, import_job_id, geometry, properties)
               VALUES ($1, $2, $3,
                       ST_SetSRID(ST_MakePoint($4, $5), 4326), $6::jsonb)`,
              [
                tenantId,
                layerId,
                importId,
                -8.6 + index * 0.01 + featureIndex * 0.001,
                41.1,
                JSON.stringify(properties),
              ],
            );
          }
        }
        await client.query(
          `INSERT INTO open_data_export_jobs
             (id, tenant_id, dataset_id, created_by)
           VALUES ($1, $2, $3, $4)`,
          [exportId, tenantId, datasetId, userId],
        );
        return {
          tenantId,
          userId,
          layerId,
          datasetId,
          exportId,
          importId: latestImportId,
        };
      },
    );
  }

  function deps(
    uploadObject: (
      storage: Storage,
      key: string,
      body: Readable | Buffer,
      contentType: string,
    ) => Promise<void>,
  ) {
    return {
      geospatialPool: pool,
      storage,
      logger,
      batchSize: 1,
      uploadObject,
    };
  }

  function message(
    event: EventEnvelope,
    deliveryCount: number,
  ): JsMsg {
    return makeOpenDataExportMessage({
      subject: `civitas.events.${event.eventType}`,
      data: new TextEncoder().encode(JSON.stringify(event)),
      deliveryCount,
      ack: vi.fn(),
      nak: vi.fn(),
      working: vi.fn(),
    });
  }

  it("streams the latest completed import with an allowlist and an isolated key", async () => {
    const fixture = await seedFixture([
      {
        completedAt: "2026-01-01T00:00:00.000Z",
        features: [{ name: "Old import" }],
      },
      {
        completedAt: "2026-02-01T00:00:00.000Z",
        features: [
          { name: "Allowed", secret: "must-not-leak" },
          { name: "Also allowed" },
        ],
      },
    ]);
    const uploads: Array<{ key: string; body: string; contentType: string }> = [];
    const workerDeps = deps(async (_storage, key, body, contentType) => {
      uploads.push({ key, body: await bodyText(body), contentType });
    });

    const result = await processOpenDataExportJob(workerDeps, {
      tenantId: fixture.tenantId,
      exportId: fixture.exportId,
      datasetId: fixture.datasetId,
    });

    expect(result).toBe("completed");
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.key).toBe(
      openDataExportObjectKey(fixture.tenantId, fixture.exportId),
    );
    expect(uploads[0]?.contentType).toBe("application/geo+json");
    expect(uploads[0]?.body).not.toContain("Old import");
    expect(uploads[0]?.body).not.toContain("must-not-leak");
    const geojson = JSON.parse(uploads[0]!.body) as {
      features: Array<{ properties: Record<string, unknown> }>;
    };
    expect(geojson.features).toHaveLength(2);
    expect(
      geojson.features.map((feature) => feature.properties),
    ).toEqual(
      expect.arrayContaining([{ name: "Allowed" }, { name: "Also allowed" }]),
    );

    const state = await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const result = await client.query<{
          status: string;
          feature_count: number;
          bytes: string;
          storage_key: string;
        }>(
          "SELECT status, feature_count, bytes, storage_key FROM open_data_export_jobs WHERE id = $1",
          [fixture.exportId],
        );
        return result.rows[0]!;
      },
    );
    expect(state.status).toBe("completed");
    expect(state.feature_count).toBe(2);
    expect(Number(state.bytes)).toBe(Buffer.byteLength(uploads[0]!.body));
    expect(state.storage_key).toBe(uploads[0]?.key);

    await expect(
      processOpenDataExportJob(workerDeps, {
        tenantId: fixture.tenantId,
        exportId: fixture.exportId,
        datasetId: fixture.datasetId,
      }),
    ).resolves.toBe("skipped");
    expect(uploads).toHaveLength(1);
  });

  it("records bounded counts even when an upload adapter does not consume the stream", async () => {
    const fixture = await seedFixture();
    const upload = vi.fn(async () => undefined);
    const result = await processOpenDataExportJob(deps(upload), {
      tenantId: fixture.tenantId,
      exportId: fixture.exportId,
      datasetId: fixture.datasetId,
    });
    expect(result).toBe("completed");
    const state = await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const result = await client.query<{
          feature_count: number;
          bytes: string;
        }>(
          "SELECT feature_count, bytes FROM open_data_export_jobs WHERE id = $1",
          [fixture.exportId],
        );
        return result.rows[0]!;
      },
    );
    expect(state.feature_count).toBe(1);
    expect(Number(state.bytes)).toBeGreaterThan(0);
  });

  it("revalidates job and dataset ownership instead of trusting the envelope", async () => {
    const fixture = await seedFixture();
    const upload = vi.fn(async () => undefined);
    const result = await processOpenDataExportJob(deps(upload), {
      tenantId: randomUUID(),
      exportId: fixture.exportId,
      datasetId: fixture.datasetId,
    });
    expect(result).toBe("skipped");
    expect(upload).not.toHaveBeenCalled();
  });

  it("records generic storage failures, retries, and dead-letters at the delivery bound", async () => {
    const fixture = await seedFixture();
    const event = buildOpenDataExportRequestedEvent(
      fixture.tenantId,
      fixture.datasetId,
      fixture.exportId,
    );
    const publishDeadLetter = vi.fn(async () => undefined);
    const workerDeps = deps(async () => {
      throw new Error("secret storage detail");
    });
    const options = {
      js: {} as JetStreamClient,
      deps: workerDeps,
      publishDeadLetter,
    };

    const first = message(event, 1);
    await handleOpenDataExportMessage(options, first);
    expect(first.nak).toHaveBeenCalled();
    expect(first.ack).not.toHaveBeenCalled();
    expect(publishDeadLetter).not.toHaveBeenCalled();

    const failed = await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const result = await client.query<{
          status: string;
          error_summary: string;
        }>(
          "SELECT status, error_summary FROM open_data_export_jobs WHERE id = $1",
          [fixture.exportId],
        );
        return result.rows[0]!;
      },
    );
    expect(failed.status).toBe("failed");
    expect(failed.error_summary).toBe(
      OPEN_DATA_EXPORT_FAILURE_SUMMARIES.storage,
    );
    expect(failed.error_summary).not.toContain("secret storage detail");

    const last = message(event, OPEN_DATA_EXPORT_MAX_DELIVERIES);
    await handleOpenDataExportMessage(options, last);
    expect(publishDeadLetter).toHaveBeenCalledOnce();
    expect(last.ack).toHaveBeenCalled();
    expect(last.nak).not.toHaveBeenCalled();
  });
});
