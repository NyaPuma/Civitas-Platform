import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { createPool, withTenantTransaction, type Pool } from "@civitas/db";
import { projectEvent } from "../../src/audit-consumer.ts";
import { runOutboxBatch } from "../../src/outbox-relay.ts";
import {
  auditUrl,
  buildEvent,
  insertOutboxRow,
  integrationEnabled,
  migrateWorkerTestDatabases,
  operationsMigrationUrl,
  relayUrl,
  resetWorkerTestDatabases,
} from "../helpers.ts";

const logger = { info: () => {}, warn: () => {}, error: () => {} };

describe.skipIf(!integrationEnabled)("worker projections", () => {
  let auditPool: Pool;
  let relayPool: Pool;

  beforeAll(async () => {
    await migrateWorkerTestDatabases();
    auditPool = createPool({
      connectionString: auditUrl!,
      applicationName: "test-audit",
    });
    relayPool = createPool({
      connectionString: relayUrl!,
      applicationName: "test-relay",
    });
  });

  afterAll(async () => {
    await auditPool?.end();
    await relayPool?.end();
  });

  beforeEach(async () => {
    await resetWorkerTestDatabases();
  });

  it("projects each event exactly once and keeps it tenant-scoped", async () => {
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const event = buildEvent(tenantA);
    const published: string[] = [];
    const deps = {
      auditPool,
      publishRealtime: async (tenantId: string) => {
        published.push(tenantId);
      },
      logger,
    };

    expect(await projectEvent(deps, event)).toBe(true);
    expect(await projectEvent(deps, event)).toBe(false);
    expect(published).toEqual([tenantA]);

    const otherTenant = await withTenantTransaction(
      auditPool,
      { tenantId: tenantB, actorId: randomUUID() },
      async (client) => (await client.query("SELECT id FROM audit_events")).rowCount,
    );
    expect(otherTenant).toBe(0);

    const ownTenant = await withTenantTransaction(
      auditPool,
      { tenantId: tenantA, actorId: event.actor.id },
      async (client) => (await client.query("SELECT id FROM audit_events")).rowCount,
    );
    expect(ownTenant).toBe(1);
  });

  it("also forwards located incident hints to the public-map topic", async () => {
    const tenant = randomUUID();
    const notifications: Array<{ tenantId: string; topic: string }> = [];
    const deps = {
      auditPool,
      publishRealtime: async (tenantId: string, notification: { topic: string }) => {
        notifications.push({ tenantId, topic: notification.topic });
      },
      logger,
    };

    const located = buildEvent(tenant, {
      data: { status: "reported", severity: "medium", located: true },
    });
    expect(await projectEvent(deps, located)).toBe(true);
    expect(notifications).toEqual([
      { tenantId: tenant, topic: "operational-feed" },
      { tenantId: tenant, topic: "public-map" },
    ]);

    notifications.length = 0;
    const unlocated = buildEvent(tenant, {
      data: { status: "reported", severity: "medium", located: false },
    });
    expect(await projectEvent(deps, unlocated)).toBe(true);
    expect(notifications).toEqual([
      { tenantId: tenant, topic: "operational-feed" },
    ]);
  });

  it("publishes pending outbox rows once and marks them", async () => {
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    await insertOutboxRow(operationsMigrationUrl!, buildEvent(tenantA));
    await insertOutboxRow(operationsMigrationUrl!, buildEvent(tenantB));

    const published: string[] = [];
    const deps = {
      relayPool,
      publish: async (event: { tenantId: string }) => {
        published.push(event.tenantId);
      },
      logger,
    };
    expect(await runOutboxBatch(deps)).toBe(2);
    expect(new Set(published)).toEqual(new Set([tenantA, tenantB]));
    expect(await runOutboxBatch(deps)).toBe(0);
  });

  it("retains a row when publishing fails", async () => {
    await insertOutboxRow(operationsMigrationUrl!, buildEvent(randomUUID()));
    const deps = {
      relayPool,
      publish: async () => {
        throw new Error("broker down");
      },
      logger,
    };
    expect(await runOutboxBatch(deps)).toBe(0);
    const check = new pg.Client({ connectionString: relayUrl });
    await check.connect();
    try {
      const row = await check.query<{
        published_at: Date | null;
        attempts: number;
        last_error: string | null;
      }>("SELECT published_at, attempts, last_error FROM outbox");
      expect(row.rows[0]?.published_at).toBeNull();
      expect(row.rows[0]?.attempts).toBe(1);
      expect(row.rows[0]?.last_error).toContain("broker down");
    } finally {
      await check.end();
    }
  });
});
