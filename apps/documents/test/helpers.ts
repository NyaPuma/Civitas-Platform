import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations } from "@civitas/db";
import { createTestKeys, tenantToken, type TestKeys } from "@civitas/testing";
import { buildDocumentsApp, type DocumentsApp } from "../src/app.ts";

export const databaseUrl = process.env.TEST_DOCUMENTS_DATABASE_URL;
export const migrationUrl = process.env.TEST_DOCUMENTS_MIGRATION_URL;
export const s3Endpoint = process.env.S3_ENDPOINT;
export const integrationEnabled = Boolean(
  databaseUrl && migrationUrl && s3Endpoint,
);

export interface TenantFixture {
  tenantId: string;
  userId: string;
}

export function newTenantFixture(): TenantFixture {
  return { tenantId: randomUUID(), userId: randomUUID() };
}

export async function migrateDocumentsTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetDocumentsTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query("TRUNCATE TABLE documents, document_folders, outbox CASCADE");
  } finally {
    await client.end();
  }
}

export interface DocumentsTestApp {
  built: DocumentsApp;
  keys: TestKeys;
  alpha: TenantFixture;
}

export async function createDocumentsTestApp(
  options: { rateLimitPerMinute?: number } = {},
): Promise<DocumentsTestApp> {
  const keys = await createTestKeys();
  const alpha = newTenantFixture();
  const built = await buildDocumentsApp({
    config: {
      port: 0,
      databaseUrl: databaseUrl!,
      publicKeyBase64: keys.publicKeyBase64,
      trustProxy: true,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 600,
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      maxDocumentBytes: 1024,
      signedUrlTtlSeconds: 60,
      identityUrl: "http://127.0.0.1:1",
      storage: {
        endpoint: s3Endpoint!,
        publicEndpoint: s3Endpoint!,
        region: process.env.S3_REGION ?? "us-east-1",
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "civitas",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "civitas_dev_only",
        bucket: "civitas-documents-test",
        forcePathStyle: true,
      },
    },
    resolveTenant: async (host) =>
      host === "alpha.test"
        ? { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" }
        : null,
    logLevel: "silent",
  });
  return { built, keys, alpha };
}

export async function tokenFor(
  keys: TestKeys,
  tenant: TenantFixture,
  permissions: string[] = ["documents:read", "documents:write"],
  role: "tenant_admin" | "operator" | "viewer" = "tenant_admin",
): Promise<string> {
  return tenantToken(keys, {
    tenantId: tenant.tenantId,
    userId: tenant.userId,
    permissions,
    role,
  });
}
