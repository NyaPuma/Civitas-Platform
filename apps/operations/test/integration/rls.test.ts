import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { withTenantTransaction } from "@civitas/db";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  relayUrl,
  resetOperationsTestDatabase,
  seedIncident,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("row level security", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp();
    alpha = newTenantFixture();
    beta = newTenantFixture();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
  });

  it("hides other tenants' rows and rejects cross-tenant writes as the app role", async () => {
    const alphaId = await seedIncident(test.built.pool, alpha, "Alpha fire");
    await seedIncident(test.built.pool, beta, "Beta flood");

    const client = await test.built.pool.connect();
    try {
      const withoutContext = await client.query("SELECT id FROM incidents");
      expect(withoutContext.rowCount).toBe(0);

      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [
        alpha.tenantId,
      ]);
      const withContext = await client.query<{ id: string }>(
        "SELECT id FROM incidents",
      );
      expect(withContext.rows.map((row) => row.id)).toEqual([alphaId]);

      await expect(
        client.query(
          `INSERT INTO incidents (tenant_id, title, type, severity, created_by)
           VALUES ($1, 'cross tenant', 'fire', 'low', $2)`,
          [beta.tenantId, beta.userId],
        ),
      ).rejects.toThrow(/row-level security/);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    // Pooled connections must not retain tenant context after a transaction.
    const afterPool = await test.built.pool.query("SELECT id FROM incidents");
    expect(afterPool.rowCount).toBe(0);
  });

  it("lets the relay read outbox rows across tenants but nothing else", async () => {
    for (const tenant of [alpha, beta]) {
      await withTenantTransaction(
        test.built.pool,
        { tenantId: tenant.tenantId, actorId: tenant.userId },
        async (client) => {
          await client.query(
            "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, 'operations.incident.created', '{}')",
            [tenant.tenantId],
          );
        },
      );
    }
    if (!relayUrl) return;
    const relay = new pg.Client({ connectionString: relayUrl });
    await relay.connect();
    try {
      const rows = await relay.query<{ tenant_id: string }>(
        "SELECT tenant_id FROM outbox",
      );
      expect(new Set(rows.rows.map((row) => row.tenant_id))).toEqual(
        new Set([alpha.tenantId, beta.tenantId]),
      );
      await expect(relay.query("SELECT id FROM incidents")).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await relay.end();
    }
  });
});
