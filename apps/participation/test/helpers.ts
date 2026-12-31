import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations } from "@civitas/db";
import type { TenantResolver } from "@civitas/tenancy";
import { createTestKeys, tenantToken, type TestKeys } from "@civitas/testing";
import { buildParticipationApp, type ParticipationApp } from "../src/app.ts";
import type { MinutesResolver } from "../src/routes/public-assembly.ts";

export const databaseUrl = process.env.TEST_PARTICIPATION_DATABASE_URL;
export const migrationUrl = process.env.TEST_PARTICIPATION_MIGRATION_URL;
export const integrationEnabled = Boolean(databaseUrl && migrationUrl);

export interface TenantFixture {
  tenantId: string;
  userId: string;
}

export function newTenantFixture(): TenantFixture {
  return { tenantId: randomUUID(), userId: randomUUID() };
}

export async function migrateParticipationTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetParticipationTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query(
      "TRUNCATE TABLE outbox, ballot_receipts, ballots, voter_registry, voter_eligibility, result_snapshots, assembly_voting_records, assembly_motion_versions, assembly_motions, assembly_agenda_items, assembly_meetings, proposal_revisions, proposal_documents, proposal_assessments, proposals, proposal_counters, budget_cycles, transparency_contracts, kpi_values, kpi_indicators, programme_projects, consultation_comments, whistleblowing_reports, information_requests, accessibility_feedback CASCADE",
    );
  } finally {
    await client.end();
  }
}

export interface ParticipationTestApp {
  built: ParticipationApp;
  keys: TestKeys;
  alpha: TenantFixture;
  beta: TenantFixture;
}

export async function createParticipationTestApp(
  options: {
    rateLimitPerMinute?: number;
    publicProposalRateLimitPerMinute?: number;
    publicProposalGlobalRateLimitPerMinute?: number;
    resolveTenant?: TenantResolver;
    resolveMinutes?: MinutesResolver;
    allowFixtureIdentity?: boolean;
    /** Voter OIDC passthrough; unset fields stay disabled (empty). */
    voterOidc?: {
      issuer?: string;
      audience?: string;
      jwksUrl?: string;
      authUrl?: string;
      tokenUrl?: string;
      clientId?: string;
      clientSecret?: string;
      redirectUri?: string;
      scopes?: string;
      eligibilityClaim?: string;
      hashPepper?: string;
    };
    /** Citizen identity budgets; unset fields keep the app defaults. */
    voterRateLimits?: {
      loginPerMinute?: number;
      loginGlobalPerMinute?: number;
      assertionPerMinute?: number;
      assertionGlobalPerMinute?: number;
      callbackPerMinute?: number;
    };
  } = {},
): Promise<ParticipationTestApp> {
  const keys = await createTestKeys();
  const alpha = newTenantFixture();
  const beta = newTenantFixture();
  const built = await buildParticipationApp({
    config: {
      port: 0,
      databaseUrl: databaseUrl!,
      publicKeyBase64: keys.publicKeyBase64,
      identityUrl: process.env.IDENTITY_URL ?? "http://127.0.0.1:4001",
      documentsUrl: process.env.DOCUMENTS_URL ?? "http://127.0.0.1:4007",
      trustProxy: true,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 600,
      publicProposalRateLimitPerMinute:
        options.publicProposalRateLimitPerMinute ?? 10,
      publicProposalGlobalRateLimitPerMinute:
        options.publicProposalGlobalRateLimitPerMinute ?? 120,
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      allowFixtureIdentity: options.allowFixtureIdentity ?? false,
      voterIssuer: options.voterOidc?.issuer ?? "",
      voterAudience: options.voterOidc?.audience ?? "",
      voterJwksUrl: options.voterOidc?.jwksUrl ?? "",
      voterAuthUrl: options.voterOidc?.authUrl ?? "",
      voterTokenUrl: options.voterOidc?.tokenUrl ?? "",
      voterClientId: options.voterOidc?.clientId ?? "",
      voterClientSecret: options.voterOidc?.clientSecret ?? "",
      voterRedirectUri: options.voterOidc?.redirectUri ?? "",
      voterScopes: options.voterOidc?.scopes ?? "openid",
      voterEligibilityClaim: options.voterOidc?.eligibilityClaim ?? "sub",
      voterHashPepper: options.voterOidc?.hashPepper ?? "",
      fieldEncryptionKeyBase64:
        process.env.FIELD_ENCRYPTION_KEY_BASE64 ??
        Buffer.alloc(32, 11).toString("base64"),
    },
    ...(options.resolveTenant ? { resolveTenant: options.resolveTenant } : {}),
    ...(options.resolveMinutes ? { resolveMinutes: options.resolveMinutes } : {}),
    ...(options.voterRateLimits
      ? { voterRateLimits: options.voterRateLimits }
      : {}),
    logLevel: "silent",
  });
  return { built, keys, alpha, beta };
}

export async function tokenFor(
  keys: TestKeys,
  tenant: TenantFixture,
  permissions?: string[],
  role: "tenant_admin" | "operator" | "viewer" = "tenant_admin",
): Promise<string> {
  return tenantToken(keys, {
    tenantId: tenant.tenantId,
    userId: tenant.userId,
    role,
    ...(permissions ? { permissions } : {}),
  });
}
