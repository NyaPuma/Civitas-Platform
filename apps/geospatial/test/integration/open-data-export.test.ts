import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient } from "redis";
import { withTenantTransaction } from "@civitas/db";
import { openDataExportObjectKey } from "@civitas/contracts";
import type { Storage } from "@civitas/object-storage";
import { readBoundedPublicOpenDataExport } from "../../src/open-data-export.ts";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  seedFeature,
  seedImportJob,
  seedLayer,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

const STAFF = "/open-data/datasets";
const PUBLIC = "/public/open-data";

describe.skipIf(!integrationEnabled)("public open data exports", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let writerToken: string;
  let redis: ReturnType<typeof createClient>;
  const presignCalls: Array<{ key: string; expiresInSeconds: number }> = [];
  const storage = {
    internal: { destroy: () => undefined },
    signing: { destroy: () => undefined },
    bucket: "export-test",
  } as unknown as Storage;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    beta = newTenantFixture();
    redis = createClient({
      url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    await redis.connect();
    test = await createGeospatialTestApp({
      config: {
        openDataExportMaxFeatures: 1,
        openDataExportMaxBytes: 100_000,
        openDataExportSignedUrlTtlSeconds: 60,
      },
      storage,
      presignDownload: async (_storage, key, expiresInSeconds) => {
        presignCalls.push({ key, expiresInSeconds });
        return `https://downloads.test/signed?expires=${expiresInSeconds}&call=${presignCalls.length}`;
      },
      resolveTenant: async (host) => {
        if (host === "alpha.test") {
          return {
            tenantId: test.alpha.tenantId,
            status: "active",
            slug: "alpha",
            name: "Alpha",
          };
        }
        if (host === "beta.test") {
          return {
            tenantId: beta.tenantId,
            status: "active",
            slug: "beta",
            name: "Beta",
          };
        }
        if (host === "suspended.test") {
          return {
            tenantId: newTenantFixture().tenantId,
            status: "suspended",
            slug: "suspended",
          };
        }
        return null;
      },
    });
    writerToken = await tokenFor(test.keys, test.alpha);
  });

  afterAll(async () => {
    await test?.built.app.close();
    if (redis?.isOpen) await redis.quit();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
    presignCalls.length = 0;
    const keys = await redis.keys("odc:*");
    const quotaKeys = await redis.keys("rl:open-data-public*");
    const all = [...keys, ...quotaKeys];
    if (all.length > 0) await redis.del(all);
  });

  async function seedPublished(
    tenant: TenantFixture,
    token: string,
    properties: Array<Record<string, unknown>>,
  ): Promise<{ layerId: string; importId: string; dataset: Record<string, unknown> }> {
    const layerId = await seedLayer(test.built.pool, tenant, "roads");
    const importId = await seedImportJob(test.built.pool, tenant, layerId);
    for (const [index, featureProperties] of properties.entries()) {
      await seedFeature(
        test.built.pool,
        tenant,
        layerId,
        importId,
        [-8.6 + index * 0.01, 41.1],
        featureProperties,
      );
    }
    const created = await test.built.app.inject({
      method: "POST",
      url: STAFF,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        slug: "roads",
        title: "Roads",
        description: "Public roads",
        layerId,
        licence: "CC0-1.0",
        updateFrequency: "weekly",
        formats: ["geojson", "json", "csv"],
        allowedProperties: ["name"],
      },
    });
    expect(created.statusCode).toBe(201);
    const dataset = created.json() as Record<string, unknown>;
    const published = await test.built.app.inject({
      method: "POST",
      url: `${STAFF}/${dataset.id}/publish`,
      headers: { authorization: `Bearer ${token}` },
      payload: { expectedVersion: dataset.version },
    });
    expect(published.statusCode).toBe(200);
    return { layerId, importId, dataset: { ...dataset, version: (dataset.version as number) + 1 } };
  }

  it("returns a small allowlisted GeoJSON download synchronously", async () => {
    await seedPublished(test.alpha, writerToken, [
      { name: "Allowed", secret: "must-not-leak" },
    ]);

    const response = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download`,
      headers: { host: "alpha.test" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/geo+json");
    expect(response.headers["content-disposition"]).toContain("roads.geojson");
    expect(response.headers["cache-control"]).toBe("no-store");
    const body = response.json() as {
      type: string;
      features: Array<{ properties: Record<string, unknown> }>;
    };
    expect(body.type).toBe("FeatureCollection");
    expect(body.features).toHaveLength(1);
    expect(body.features[0]?.properties).toEqual({ name: "Allowed" });
    expect(response.body).not.toContain("must-not-leak");

    const csv = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download?format=csv`,
      headers: { host: "alpha.test" },
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain("roads.csv");
    expect(csv.body).toContain("id,name,geometry");
    expect(csv.body).toContain("Allowed");
    expect(csv.body).not.toContain("must-not-leak");

    const json = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download?format=json`,
      headers: { host: "alpha.test" },
    });
    expect(json.statusCode).toBe(200);
    expect(json.headers["content-type"]).toContain("application/json");
    expect(json.headers["content-disposition"]).toContain("roads.json");
  });

  it("falls back to asynchronous export when the bounded byte probe is exceeded", async () => {
    await seedPublished(test.alpha, writerToken, [{ name: "A feature" }]);
    const result = await readBoundedPublicOpenDataExport(
      test.built.pool,
      test.alpha.tenantId,
      "roads",
      { maxFeatures: 100, maxBytes: 1 },
    );
    expect(result).toEqual({ kind: "async", reason: "bytes" });
  });

  it("queues a large export atomically and keeps status tenant-scoped and uncached", async () => {
    await seedPublished(test.alpha, writerToken, [
      { name: "One" },
      { name: "Two" },
    ]);

    const started = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download`,
      headers: { host: "alpha.test" },
    });
    expect(started.statusCode).toBe(202);
    const queued = started.json() as {
      id: string;
      status: string;
      statusUrl: string;
    };
    expect(queued.status).toBe("queued");
    expect(queued.statusUrl).toContain(`/public/open-data/exports/${queued.id}`);
    expect(started.headers["cache-control"]).toBe("no-store");
    expect(started.headers.location).toBe(queued.statusUrl);

    const state = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const jobs = await client.query("SELECT id, status FROM open_data_export_jobs");
        const outbox = await client.query(
          "SELECT event_type, payload FROM outbox",
        );
        return { jobs: jobs.rows, outbox: outbox.rows };
      },
    );
    expect(state.jobs).toEqual([{ id: queued.id, status: "queued" }]);
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0]?.event_type).toBe(
      "geospatial.open-data-export.requested",
    );
    expect(state.outbox[0]?.payload).toMatchObject({
      eventType: "geospatial.open-data-export.requested",
      data: { datasetId: expect.any(String), exportId: queued.id },
    });

    const status = await test.built.app.inject({
      method: "GET",
      url: queued.statusUrl,
      headers: { host: "alpha.test" },
    });
    expect(status.statusCode).toBe(200);
    expect(status.headers["cache-control"]).toBe("no-store");
    expect(status.json()).not.toHaveProperty("tenantId");
    expect(status.json()).not.toHaveProperty("storageKey");

    const crossTenant = await test.built.app.inject({
      method: "GET",
      url: queued.statusUrl,
      headers: { host: "beta.test" },
    });
    expect(crossTenant.statusCode).toBe(404);
  });

  it("fails closed for another tenant and a withdrawn dataset", async () => {
    const { dataset } = await seedPublished(test.alpha, writerToken, [
      { name: "One" },
    ]);

    const crossTenant = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download`,
      headers: { host: "beta.test" },
    });
    expect(crossTenant.statusCode).toBe(404);

    const withdrawn = await test.built.app.inject({
      method: "POST",
      url: `${STAFF}/${dataset.id}/withdraw`,
      headers: { authorization: `Bearer ${writerToken}` },
      payload: { expectedVersion: dataset.version },
    });
    expect(withdrawn.statusCode).toBe(200);
    const afterWithdrawal = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/datasets/roads/download`,
      headers: { host: "alpha.test" },
    });
    expect(afterWithdrawal.statusCode).toBe(404);
  });

  it("signs completed downloads with a short-lived URL without exposing storage metadata", async () => {
    const { dataset } = await seedPublished(test.alpha, writerToken, [
      { name: "One" },
    ]);
    const exportId = randomUUID();
    const key = openDataExportObjectKey(test.alpha.tenantId, exportId);
    await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        await client.query(
          `INSERT INTO open_data_export_jobs
             (id, tenant_id, dataset_id, status, format, feature_count, bytes,
              storage_key, created_by, started_at, completed_at)
           VALUES ($1, $2, $3, 'completed', 'geojson', 1, 123, $4, $5, now(), now())`,
          [exportId, test.alpha.tenantId, dataset.id, key, test.alpha.userId],
        );
      },
    );

    const response = await test.built.app.inject({
      method: "GET",
      url: `${PUBLIC}/exports/${exportId}`,
      headers: { host: "alpha.test" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(presignCalls).toEqual([{ key, expiresInSeconds: 60 }]);
    const body = response.json() as Record<string, unknown>;
    expect(body.downloadUrl).toContain("expires=60");
    expect(body).not.toHaveProperty("tenantId");
    expect(body).not.toHaveProperty("storageKey");
    expect(body).not.toHaveProperty("datasetId");
  });
});
