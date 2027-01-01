import path from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { runMigrations, withTenantTransaction } from "@civitas/db";
import { createTestKeys, tenantToken, type TestKeys } from "@civitas/testing";
import type { TenantResolver } from "@civitas/tenancy";
import { buildOperationsApp, type OperationsApp } from "../src/app.ts";

export const databaseUrl = process.env.TEST_OPERATIONS_DATABASE_URL;
export const migrationUrl = process.env.TEST_OPERATIONS_MIGRATION_URL;
export const relayUrl = process.env.TEST_RELAY_DATABASE_URL;
export const integrationEnabled = Boolean(databaseUrl && migrationUrl);

export async function migrateOperationsTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: migrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
}

export async function resetOperationsTestDatabase(): Promise<void> {
  const client = new pg.Client({ connectionString: migrationUrl });
  await client.connect();
  try {
    await client.query(
      "TRUNCATE TABLE incidents, incident_history, incident_resources, resources, outbox, operation_log_entries, emergency_plans, plan_checklist_items, shifts, stock_items, stock_movements, volunteers, vulnerable_contacts, road_closures, work_orders, incident_reports, incident_photos, service_request_messages, csat_responses, citizen_complaints, payment_references, appointment_bookings, appointment_services, service_requests, service_forms, social_cases, housing_applications, housing_properties, education_enrolments, education_meals, culture_bookings, culture_spaces, library_loans, library_books, association_grants, associations, campaign_registrations, health_campaigns, pharmacy_duty, tourism_routes, stall_licences, commerce_listings, investor_interests, cemetery_plots, treasury_instalments, treasury_invoices, vehicle_reservations, fuel_logs, vehicles, asset_inspections, maintenance_plans, assets, internal_dispatches, managed_contracts, employee_leave_requests, staff_announcements, safety_reports, webhook_deliveries, webhook_endpoints, notification_deliveries, notification_templates, urban_inspections, enforcement_reports, urban_licences, ai_triage_suggestions, ai_systems CASCADE",
    );
  } finally {
    await client.end();
  }
}

export interface OperationsTestApp {
  built: OperationsApp;
  keys: TestKeys;
}

export async function createOperationsTestApp(
  options: {
    rateLimitPerMinute?: number;
    publicReportRateLimitPerMinute?: number;
    publicReportGlobalRateLimitPerMinute?: number;
    publicReportSlaHours?: number;
    paymentsCallbackSecret?: string;
    paymentsMbEntity?: string;
    publicTrackRateLimitPerMinute?: number;
    resolveTenant?: TenantResolver;
    fieldEncryptionKeyBase64?: string;
    ipmaBaseUrl?: string;
    withStorage?: boolean;
  } = {},
): Promise<OperationsTestApp> {
  const keys = await createTestKeys();
  const built = await buildOperationsApp({
    config: {
      port: 0,
      databaseUrl: databaseUrl!,
      publicKeyBase64: keys.publicKeyBase64,
      identityUrl: "http://127.0.0.1:1",
      trustProxy: true,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 600,
      publicReportRateLimitPerMinute:
        options.publicReportRateLimitPerMinute ?? 10,
      publicReportGlobalRateLimitPerMinute:
        options.publicReportGlobalRateLimitPerMinute ?? 120,
      publicReportSlaHours: options.publicReportSlaHours ?? 72,
      publicTrackRateLimitPerMinute:
        options.publicTrackRateLimitPerMinute ?? 30,
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      fieldEncryptionKeyBase64:
        options.fieldEncryptionKeyBase64 ??
        Buffer.alloc(32, 9).toString("base64"),
      ipmaBaseUrl: options.ipmaBaseUrl ?? "",
      paymentsCallbackSecret:
        options.paymentsCallbackSecret ?? "test-payments-secret",
      paymentsMbEntity: options.paymentsMbEntity ?? "12345",
      notificationsGatewaySecret: "test-notification-secret",
      ...(options.withStorage && process.env.S3_ENDPOINT
        ? {
            storage: {
              endpoint: process.env.S3_ENDPOINT,
              publicEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT,
              region: process.env.S3_REGION ?? "us-east-1",
              accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "civitas",
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "civitas_dev_only",
              bucket: process.env.S3_BUCKET ?? "civitas-documents",
              forcePathStyle: true,
            },
          }
        : {}),
    },
    ...(options.resolveTenant ? { resolveTenant: options.resolveTenant } : {}),
    logLevel: "silent",
  });
  return { built, keys };
}

export interface TenantFixture {
  tenantId: string;
  userId: string;
}

export function newTenantFixture(): TenantFixture {
  return { tenantId: randomUUID(), userId: randomUUID() };
}

export async function seedIncident(
  pool: OperationsApp["pool"],
  tenant: TenantFixture,
  title: string,
): Promise<string> {
  return withTenantTransaction(
    pool,
    { tenantId: tenant.tenantId, actorId: tenant.userId },
    async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO incidents (tenant_id, title, type, severity, created_by)
         VALUES ($1, $2, 'fire', 'medium', $3) RETURNING id`,
        [tenant.tenantId, title, tenant.userId],
      );
      return result.rows[0]!.id;
    },
  );
}

export async function tokenFor(
  keys: TestKeys,
  tenant: TenantFixture,
  permissions: string[] = [
    "incidents:read",
    "incidents:write",
    "resources:read",
    "resources:write",
    "admin:manage",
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
