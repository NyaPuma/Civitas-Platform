import path from "node:path";
import { runMigrations } from "@civitas/db";
import { hashPassword } from "@civitas/service-kit";
import { createTestKeys, type TestKeys } from "@civitas/testing";
import { buildIdentityApp, type IdentityApp } from "../src/app.ts";
import { totpCode } from "../src/totp.ts";
import type { IdentityConfig } from "../src/config.ts";
import pg from "pg";

export const TEST_PASSWORD = "correct horse battery staple";

export const databaseUrl = process.env.TEST_IDENTITY_DATABASE_URL;
export const migrationUrl = process.env.TEST_IDENTITY_MIGRATION_URL;
export const integrationEnabled = Boolean(databaseUrl && migrationUrl);

export async function migrateIdentityTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetIdentityTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query("TRUNCATE TABLE tenants, users CASCADE");
  } finally {
    await client.end();
  }
}

export interface IdentityTestApp {
  built: IdentityApp;
  keys: TestKeys;
}

export async function createIdentityTestApp(
  options: { redisUrl?: string | null } = {},
): Promise<IdentityTestApp> {
  const keys = await createTestKeys();
  const config: IdentityConfig = {
    port: 0,
    databaseUrl: databaseUrl!,
    redisUrl: "redis://127.0.0.1:6379",
    privateKeyBase64: keys.privateKeyBase64,
    publicKeyBase64: keys.publicKeyBase64,
    accessTtlSeconds: 900,
    refreshTtlSeconds: 43_200,
    trustProxy: true,
    webAllowedOrigins: ["http://*.test:3000", "http://localhost:3000"],
    fieldEncryptionKeyBase64: Buffer.alloc(32, 7).toString("base64"),
      rateLimitPerMinute: 600,
  };
  const built = await buildIdentityApp({
    config,
    redisUrl: options.redisUrl ?? null,
  });
  return { built, keys };
}

export interface SeededTenant {
  tenantId: string;
  userId: string;
}

export async function seedTenantUser(
  pool: IdentityApp["pool"],
  options: {
    slug: string;
    domain: string;
    email: string;
    role?: "tenant_admin" | "operator" | "viewer";
    platformAdmin?: boolean;
    tenantStatus?: "active" | "suspended";
  },
): Promise<SeededTenant> {
  const tenant = await pool.query<{ id: string }>(
    "INSERT INTO tenants (slug, name, status) VALUES ($1, $2, $3) RETURNING id",
    [options.slug, `${options.slug} municipality`, options.tenantStatus ?? "active"],
  );
  const tenantId = tenant.rows[0]!.id;
  await pool.query(
    "INSERT INTO tenant_domains (domain, tenant_id, is_primary) VALUES ($1, $2, true)",
    [options.domain, tenantId],
  );
  const user = await pool.query<{ id: string }>(
    "INSERT INTO users (email, password_hash, display_name, is_platform_admin) VALUES ($1, $2, $3, $4) RETURNING id",
    [options.email, await hashPassword(TEST_PASSWORD), options.email, options.platformAdmin ?? false],
  );
  const userId = user.rows[0]!.id;
  await pool.query(
    "INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)",
    [tenantId, userId, options.role ?? "tenant_admin"],
  );
  return { tenantId, userId };
}

const enrollmentSecrets = new Map<string, string>();

// Logs in and completes the MFA gate (enroll on first login, then verify
// with the cached enrollment secret) so platform-admin tests get a token.
export async function loginForTest(
  test: IdentityTestApp,
  host: string,
  email: string,
): Promise<string> {
  const login = await test.built.app.inject({
    method: "POST",
    url: "/auth/login",
    headers: { host },
    payload: { email, password: TEST_PASSWORD },
  });
  const direct = cookiesFrom(login).accessToken;
  if (direct) return direct;
  const pending = login.json() as {
    mfaRequired?: boolean;
    challengeToken?: string;
    enrollmentSecret?: string;
  };
  if (!pending.mfaRequired || !pending.challengeToken) {
    throw new Error(`login failed for ${email}: status ${login.statusCode}`);
  }
  if (pending.enrollmentSecret) {
    enrollmentSecrets.set(email, pending.enrollmentSecret);
  }
  const secret = enrollmentSecrets.get(email);
  if (!secret) throw new Error(`no enrollment secret cached for ${email}`);
  const verified = await test.built.app.inject({
    method: "POST",
    url: "/auth/mfa/verify",
    headers: { host, origin: `http://${host}:3000` },
    payload: { challengeToken: pending.challengeToken, code: totpCode(secret) },
  });
  const token = cookiesFrom(verified).accessToken;
  if (!token) {
    throw new Error(`mfa verify failed for ${email}: status ${verified.statusCode}`);
  }
  return token;
}

export function cookiesFrom(response: {
  headers: Record<string, string | number | string[] | undefined>;
}): { header: string; accessToken: string | null; refreshToken: string | null } {
  const raw = response.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const pairs = list.map((cookie) => cookie.split(";")[0] ?? "").filter(Boolean);
  const access = pairs.find((pair) => pair.startsWith("civitas_access="));
  const refresh = pairs.find((pair) => pair.startsWith("civitas_refresh="));
  return {
    header: pairs.join("; "),
    accessToken: access ? access.slice("civitas_access=".length) : null,
    refreshToken: refresh ? refresh.slice("civitas_refresh=".length) : null,
  };
}

export async function addTenantUser(
  pool: IdentityApp["pool"],
  tenantId: string,
  options: {
    email: string;
    role?: "tenant_admin" | "operator" | "viewer";
  },
): Promise<string> {
  const user = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, display_name)
     VALUES ($1, $2, $3) RETURNING id`,
    [options.email, await hashPassword(TEST_PASSWORD), options.email],
  );
  const userId = user.rows[0]!.id;
  await pool.query(
    "INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)",
    [tenantId, userId, options.role ?? "operator"],
  );
  return userId;
}
