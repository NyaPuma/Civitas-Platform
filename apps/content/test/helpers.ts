import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations } from "@civitas/db";
import { createTestKeys, tenantToken, type TestKeys } from "@civitas/testing";
import { buildContentApp, type ContentApp } from "../src/app.ts";

export const databaseUrl = process.env.TEST_CONTENT_DATABASE_URL;
export const migrationUrl = process.env.TEST_CONTENT_MIGRATION_URL;
export const integrationEnabled = Boolean(databaseUrl && migrationUrl);

export interface TenantFixture {
  tenantId: string;
  userId: string;
}

export function newTenantFixture(): TenantFixture {
  return { tenantId: randomUUID(), userId: randomUUID() };
}

export async function migrateContentTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetContentTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query(
      "TRUNCATE TABLE notices, events, editorial_articles, editorial_article_revisions, job_postings, faqs, alert_subscriptions, service_status_reports CASCADE",
    );
  } finally {
    await client.end();
  }
}

export interface ContentTestApp {
  built: ContentApp;
  keys: TestKeys;
  alpha: TenantFixture;
  beta: TenantFixture;
}

export async function createContentTestApp(
  options: { rateLimitPerMinute?: number } = {},
): Promise<ContentTestApp> {
  const keys = await createTestKeys();
  const alpha = newTenantFixture();
  const beta = newTenantFixture();
  const built = await buildContentApp({
    config: {
      port: 0,
      databaseUrl: databaseUrl!,
      publicKeyBase64: keys.publicKeyBase64,
      identityUrl: "http://127.0.0.1:1",
      trustProxy: true,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 600,
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    },
    resolveTenant: async (host) => {
      if (host === "alpha.test") {
        return { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" };
      }
      if (host === "beta.test") {
        return { tenantId: beta.tenantId, status: "active", slug: "beta", name: "Beta" };
      }
      return null;
    },
    logLevel: "silent",
  });
  return { built, keys, alpha, beta };
}

export async function tokenFor(
  keys: TestKeys,
  tenant: TenantFixture,
  permissions: string[] = [
    "content:read",
    "content:write",
    "content:review",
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
