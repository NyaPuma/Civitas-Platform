import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withTenantTransaction, type Pool } from "@civitas/db";
import { processImportJob } from "../../src/geospatial-import.ts";

const logger = { info: () => {}, warn: () => {}, error: () => {} };

const geospatialUrl = process.env.TEST_GEOSPATIAL_DATABASE_URL;
const geospatialMigrationUrl = process.env.TEST_GEOSPATIAL_MIGRATION_URL;
const enabled = Boolean(geospatialUrl && geospatialMigrationUrl);

describe.skipIf(!enabled)("geospatial import worker", () => {
  let pool: Pool;
  let uploadDir: string;

  beforeAll(async () => {
    const { runMigrations } = await import("@civitas/db");
    await runMigrations({
      connectionString: geospatialMigrationUrl!,
      migrationsDir: path.resolve(
        import.meta.dirname,
        "../../../geospatial/migrations",
      ),
    });
    pool = createPool({
      connectionString: geospatialUrl!,
      applicationName: "test-import-worker",
    });
    uploadDir = await mkdtemp(path.join(tmpdir(), "civitas-import-"));
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: geospatialMigrationUrl });
    await client.connect();
    try {
      await client.query(
        "TRUNCATE TABLE layers, import_jobs, layer_features, outbox CASCADE",
      );
    } finally {
      await client.end();
    }
  });

  interface Fixture {
    tenantId: string;
    userId: string;
    layerId: string;
    importJobId: string;
  }

  async function setupJob(lines: string[]): Promise<Fixture> {
    const tenantId = randomUUID();
    const userId = randomUUID();
    const spoolPath = path.join(uploadDir, `${tenantId}-${randomUUID()}.ndjson`);
    await writeFile(spoolPath, lines.join("\n") + "\n", "utf8");
    return withTenantTransaction(
      pool,
      { tenantId, actorId: userId },
      async (client) => {
        const layer = await client.query<{ id: string }>(
          `INSERT INTO layers (tenant_id, slug, name, created_by)
           VALUES ($1, 'parks', 'Parks', $2) RETURNING id`,
          [tenantId, userId],
        );
        const layerId = layer.rows[0]!.id;
        const job = await client.query<{ id: string }>(
          `INSERT INTO import_jobs
             (tenant_id, layer_id, source_name, spool_path, checksum_sha256, bytes, created_by)
           VALUES ($1, $2, 'fixture.ndjson', $3, 'checksum', 1, $4)
           RETURNING id`,
          [tenantId, layerId, spoolPath, userId],
        );
        return { tenantId, userId, layerId, importJobId: job.rows[0]!.id };
      },
    );
  }

  const polygon = JSON.stringify({
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-8.7, 41.1],
          [-8.6, 41.1],
          [-8.6, 41.2],
          [-8.7, 41.1],
        ],
      ],
    },
    properties: { name: "zone" },
  });

  it("imports valid features, rejects invalid ones and records provenance", async () => {
    const fixture = await setupJob([
      polygon,
      JSON.stringify({
        type: "Feature",
        geometry: { type: "Point", coordinates: [999, 999] },
      }),
      "{not json",
    ]);
    const published: string[] = [];
    const result = await processImportJob(
      {
        geospatialPool: pool,
        publishRealtime: async (tenantId) => {
          published.push(tenantId);
        },
        logger,
      },
      { tenantId: fixture.tenantId, importJobId: fixture.importJobId },
    );
    expect(result).toBe("completed");
    expect(published).toEqual([fixture.tenantId]);

    const state = await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        const features = await client.query("SELECT id FROM layer_features");
        const layer = await client.query<{
          feature_count: number;
          geometry_type: string;
          bbox_xmin: number;
          version: number;
        }>(
          "SELECT feature_count, geometry_type, bbox_xmin, version FROM layers WHERE id = $1",
          [fixture.layerId],
        );
        const job = await client.query<{
          status: string;
          total_features: number;
          imported_features: number;
          rejected_features: number;
          completed_at: Date | null;
        }>(
          `SELECT status, total_features, imported_features, rejected_features, completed_at
           FROM import_jobs WHERE id = $1`,
          [fixture.importJobId],
        );
        return {
          featureCount: features.rowCount,
          layer: layer.rows[0]!,
          job: job.rows[0]!,
        };
      },
    );
    expect(state.featureCount).toBe(1);
    expect(state.layer.feature_count).toBe(1);
    expect(state.layer.geometry_type).toBe("POLYGON");
    expect(state.layer.bbox_xmin).toBeCloseTo(-8.7);
    expect(state.layer.version).toBe(2);
    expect(state.job.status).toBe("completed");
    expect(state.job.total_features).toBe(3);
    expect(state.job.imported_features).toBe(1);
    expect(state.job.rejected_features).toBe(2);
    expect(state.job.completed_at).not.toBeNull();
  });

  it("is idempotent when the same job is processed again", async () => {
    const fixture = await setupJob([polygon]);
    const deps = {
      geospatialPool: pool,
      publishRealtime: async () => undefined,
      logger,
    };
    await processImportJob(deps, {
      tenantId: fixture.tenantId,
      importJobId: fixture.importJobId,
    });
    await processImportJob(deps, {
      tenantId: fixture.tenantId,
      importJobId: fixture.importJobId,
    });
    const count = await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => (await client.query("SELECT id FROM layer_features")).rowCount,
    );
    expect(count).toBe(1);
  });

  it("keeps imported features hidden from another tenant", async () => {
    const fixture = await setupJob([polygon]);
    await processImportJob(
      {
        geospatialPool: pool,
        publishRealtime: async () => undefined,
        logger,
      },
      { tenantId: fixture.tenantId, importJobId: fixture.importJobId },
    );
    const otherTenant = randomUUID();
    const visible = await withTenantTransaction(
      pool,
      { tenantId: otherTenant, actorId: randomUUID() },
      async (client) => (await client.query("SELECT id FROM layer_features")).rowCount,
    );
    expect(visible).toBe(0);
  });

  it("marks the job failed when the spool file is missing", async () => {
    const fixture = await setupJob([polygon]);
    await withTenantTransaction(
      pool,
      { tenantId: fixture.tenantId, actorId: fixture.userId },
      async (client) => {
        await client.query(
          "UPDATE import_jobs SET spool_path = '/nonexistent/file.ndjson' WHERE id = $1",
          [fixture.importJobId],
        );
      },
    );
    const result = await processImportJob(
      {
        geospatialPool: pool,
        publishRealtime: async () => undefined,
        logger,
      },
      { tenantId: fixture.tenantId, importJobId: fixture.importJobId },
    );
    expect(result).toBe("failed");
  });
});
