import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { runMigrations } from "@civitas/db";
import type { EventEnvelope } from "@civitas/contracts";

export const auditUrl = process.env.TEST_AUDIT_DATABASE_URL;
export const auditMigrationUrl = process.env.TEST_AUDIT_MIGRATION_URL;
export const relayUrl = process.env.TEST_RELAY_DATABASE_URL;
export const operationsMigrationUrl = process.env.TEST_OPERATIONS_MIGRATION_URL;
export const participationUrl = process.env.TEST_PARTICIPATION_DATABASE_URL;
export const participationMigrationUrl =
  process.env.TEST_PARTICIPATION_MIGRATION_URL;
export const integrationEnabled = Boolean(
  auditUrl && auditMigrationUrl && relayUrl && operationsMigrationUrl,
);
export const participationIntegrationEnabled = Boolean(
  participationUrl && participationMigrationUrl,
);

export async function migrateWorkerTestDatabases(): Promise<void> {
  await runMigrations({
    connectionString: auditMigrationUrl!,
    migrationsDir: path.resolve(import.meta.dirname, "../migrations"),
  });
  await runMigrations({
    connectionString: operationsMigrationUrl!,
    migrationsDir: path.resolve(
      import.meta.dirname,
      "../../operations/migrations",
    ),
  });
}

export async function migrateParticipationTestDatabase(): Promise<void> {
  await runMigrations({
    connectionString: participationMigrationUrl!,
    migrationsDir: path.resolve(
      import.meta.dirname,
      "../../participation/migrations",
    ),
  });
}

export async function resetParticipationTestDatabase(): Promise<void> {
  const client = new pg.Client({
    connectionString: participationMigrationUrl,
  });
  await client.connect();
  try {
    await client.query(
      "TRUNCATE TABLE outbox, ballot_receipts, ballots, voter_registry, voter_eligibility, result_snapshots, assembly_voting_records, assembly_motion_versions, assembly_motions, assembly_agenda_items, assembly_meetings, proposal_revisions, proposal_documents, proposal_assessments, proposals, proposal_counters, budget_cycles, transparency_contracts, kpi_values, kpi_indicators, programme_projects, consultation_comments, whistleblowing_reports, information_requests, accessibility_feedback CASCADE",
    );
  } finally {
    await client.end();
  }
}

export async function resetWorkerTestDatabases(): Promise<void> {
  const audit = new pg.Client({ connectionString: auditMigrationUrl });
  await audit.connect();
  try {
    await audit.query("TRUNCATE TABLE audit_events CASCADE");
  } finally {
    await audit.end();
  }
  const operations = new pg.Client({ connectionString: operationsMigrationUrl });
  await operations.connect();
  try {
    await operations.query("TRUNCATE TABLE outbox, incidents, incident_history, incident_resources, resources CASCADE");
  } finally {
    await operations.end();
  }
}

export function buildEvent(tenantId: string, overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: "operations.incident.created",
    schemaVersion: 1,
    tenantId,
    actor: { type: "user", id: randomUUID() },
    aggregate: { type: "incident", id: randomUUID(), version: 1 },
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    data: { status: "reported", severity: "medium" },
    ...overrides,
  };
}

export async function insertOutboxRow(
  connectionString: string,
  event: EventEnvelope,
): Promise<string> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [
      event.tenantId,
    ]);
    const result = await client.query<{ id: string }>(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3) RETURNING id",
      [event.tenantId, event.eventType, event],
    );
    await client.query("COMMIT");
    return result.rows[0]!.id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}
