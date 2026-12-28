import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations, withTenantTransaction } from "@civitas/db";
import { createTestKeys, tenantToken, type TestKeys } from "@civitas/testing";
import type { TenantResolver } from "@civitas/tenancy";
import {
  buildGeospatialApp,
  type GeospatialApp,
  type GeospatialAppOptions,
} from "../src/app.ts";
import type { GeospatialConfig } from "../src/config.ts";

export const databaseUrl = process.env.TEST_GEOSPATIAL_DATABASE_URL;
export const migrationUrl = process.env.TEST_GEOSPATIAL_MIGRATION_URL;
export const relayUrl = process.env.TEST_GEOSPATIAL_RELAY_DATABASE_URL;
export const integrationEnabled = Boolean(databaseUrl && migrationUrl);

export async function migrateGeospatialTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetGeospatialTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query(
      "TRUNCATE TABLE open_data_export_jobs, open_data_dataset_layers, open_data_datasets, layers, import_jobs, layer_features, outbox, support_points, risks, territorial_assessments, business_listings CASCADE",
    );
  } finally {
    await client.end();
  }
}

export interface GeospatialTestApp {
  built: GeospatialApp;
  keys: TestKeys;
  uploadDir: string;
  alpha: TenantFixture;
}

export interface GeospatialTestAppOptions {
  resolveTenant?: TenantResolver;
  config?: Partial<GeospatialConfig>;
  storage?: GeospatialAppOptions["storage"];
  presignDownload?: GeospatialAppOptions["presignDownload"];
}

export async function createGeospatialTestApp(
  options: GeospatialTestAppOptions = {},
): Promise<GeospatialTestApp> {
  const keys = await createTestKeys();
  const alpha = newTenantFixture();
  const uploadDir = await mkdtemp(path.join(tmpdir(), "civitas-uploads-"));
  const built = await buildGeospatialApp({
    config: {
      port: 0,
      databaseUrl: databaseUrl!,
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      publicKeyBase64: keys.publicKeyBase64,
      uploadDir,
      maxImportBytes: 4096,
      trustProxy: true,
      rateLimitPerMinute: 600,
      tenantConcurrencyLimit: 2,
      tenantQueueLimit: 20,
      identityUrl: "http://127.0.0.1:1",
      // High defaults keep unrelated tests clear of the public quotas; tests
      // that exercise rate limiting override these explicitly.
      publicRateLimitPerMinute: 6000,
      publicClientRateLimitPerMinute: 6000,
      publicCatalogueMaxDatasets: 100,
      ...options.config,
    },
    resolveTenant:
      options.resolveTenant ??
      (async (host) =>
        host === "alpha.test"
          ? {
              tenantId: alpha.tenantId,
              status: "active",
              slug: "alpha",
              name: "Alpha",
            }
          : null),
    logLevel: process.env.TEST_LOG_LEVEL ?? "silent",
    storage: options.storage,
    presignDownload: options.presignDownload,
  });
  return { built, keys, uploadDir, alpha };
}

export interface TenantFixture {
  tenantId: string;
  userId: string;
}

export function newTenantFixture(): TenantFixture {
  return { tenantId: randomUUID(), userId: randomUUID() };
}

export async function seedLayer(
  pool: GeospatialApp["pool"],
  tenant: TenantFixture,
  slug: string,
): Promise<string> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO layers (tenant_id, slug, name, created_by)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [tenant.tenantId, slug, `Layer ${slug}`, tenant.userId],
      );
      return result.rows[0]!.id;
    },
  );
}

export async function seedFeature(
  pool: GeospatialApp["pool"],
  tenant: TenantFixture,
  layerId: string,
  importJobId: string,
  coordinates: [number, number],
  properties: Record<string, unknown> = {},
): Promise<string> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO layer_features
           (tenant_id, layer_id, import_job_id, geometry, properties)
         VALUES ($1, $2, $3,
                 ST_SetSRID(ST_MakePoint($4, $5), 4326), $6)
         RETURNING id`,
        [
          tenant.tenantId,
          layerId,
          importJobId,
          coordinates[0],
          coordinates[1],
          properties,
        ],
      );
      return result.rows[0]!.id;
    },
  );
}

export async function seedImportJob(
  pool: GeospatialApp["pool"],
  tenant: TenantFixture,
  layerId: string,
): Promise<string> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO import_jobs
           (tenant_id, layer_id, source_name, spool_path, checksum_sha256,
            bytes, created_by, status)
         VALUES ($1, $2, 'fixture', '/dev/null', 'x', 0, $3, 'completed')
         RETURNING id`,
        [tenant.tenantId, layerId, tenant.userId],
      );
      return result.rows[0]!.id;
    },
  );
}

export async function tokenFor(
  keys: TestKeys,
  tenant: TenantFixture,
  permissions: string[] = [
    "layers:read",
    "layers:write",
    "layers:import",
    "support-points:read",
    "support-points:write",
    "risks:read",
    "risks:write",
    "territorial:read",
    "territorial:write",
  ],
  role: "tenant_admin" | "operator" | "viewer" = "tenant_admin",
): Promise<string> {
  return tenantToken(keys, {
    tenantId: tenant.tenantId,
    userId: tenant.userId,
    permissions,
    role,
  });
}

export const SAMPLE_FEATURE = {
  type: "Feature",
  id: "feature-1",
  geometry: { type: "Point", coordinates: [-8.6, 41.1] },
  properties: { name: "Riverside park" },
};
