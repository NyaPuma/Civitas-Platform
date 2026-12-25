import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPool,
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  type Pool,
} from "@civitas/db";
import {
  runParticipationRetentionSweep,
  startParticipationRetentionLoop,
} from "../../src/participation-retention.ts";
import {
  migrateParticipationTestDatabase,
  participationIntegrationEnabled,
  participationUrl,
  resetParticipationTestDatabase,
} from "../helpers.ts";

const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function hashOf(seed: string): string {
  return createHash("sha256").update(seed).digest("hex");
}

interface SeededTenant {
  tenantId: string;
  cycleId: string;
  dueReceiptHash: string;
  keptReceiptHash: string;
}

/** One cycle with a due receipt, a kept receipt, a ballot and a registry row. */
async function seedTenant(
  pool: Pool,
  tenantId: string,
  dueAgeInterval: string,
  keptAgeInterval: string,
): Promise<SeededTenant> {
  const cycleId = randomUUID();
  const dueReceiptHash = hashOf(`due-${tenantId}`);
  const keptReceiptHash = hashOf(`kept-${tenantId}`);
  await withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      await client.query(
        `INSERT INTO budget_cycles
           (id, tenant_id, name, year, budget_cents, min_proposal_cents,
            max_proposal_cents, submission_opens_at, submission_closes_at,
            review_closes_at, voting_opens_at, voting_closes_at, created_by)
         VALUES ($1, $2, 'Retention test', 2026, 100000, 100, 50000,
                 '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01',
                 '2026-05-01', $2)`,
        [cycleId, tenantId],
      );
      await client.query(
        `INSERT INTO ballot_receipts (receipt_hash, tenant_id, cycle_id, created_at)
         VALUES ($1, $2, $3, now() - $4::interval),
                ($5, $2, $3, now() - $6::interval)`,
        [
          dueReceiptHash,
          tenantId,
          cycleId,
          dueAgeInterval,
          keptReceiptHash,
          keptAgeInterval,
        ],
      );
      await client.query(
        `INSERT INTO ballots (tenant_id, cycle_id, choices)
         VALUES ($1, $2, $3)`,
        [tenantId, cycleId, JSON.stringify([randomUUID()])],
      );
      await client.query(
        `INSERT INTO voter_registry (tenant_id, cycle_id, subject_hash)
         VALUES ($1, $2, $3)`,
        [tenantId, cycleId, hashOf(`voter-${tenantId}`)],
      );
    },
  );
  return { tenantId, cycleId, dueReceiptHash, keptReceiptHash };
}

async function receiptHashes(pool: Pool, tenantId: string): Promise<string[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{ receipt_hash: string }>(
        "SELECT receipt_hash FROM ballot_receipts ORDER BY receipt_hash",
      );
      return result.rows.map((row) => row.receipt_hash);
    },
  );
}

async function countRows(
  pool: Pool,
  tenantId: string,
  table: "ballots" | "voter_registry",
): Promise<number> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM ${table}`,
      );
      return result.rows[0]!.count;
    },
  );
}

describe.skipIf(!participationIntegrationEnabled)(
  "participation receipt retention",
  () => {
    let pool: Pool;

    beforeAll(async () => {
      await migrateParticipationTestDatabase();
      pool = createPool({
        connectionString: participationUrl!,
        applicationName: "test-participation-retention",
      });
    });

    afterAll(async () => {
      await pool?.end();
    });

    beforeEach(async () => {
      await resetParticipationTestDatabase();
    });

    it("enumerates due tenants as civitas_app despite FORCE RLS", async () => {
      const alpha = await seedTenant(pool, randomUUID(), "91 days", "89 days");
      const beta = await seedTenant(
        pool,
        randomUUID(),
        "90 days 1 hour",
        "90 days - 1 hour",
      );

      const result = await pool.query<{ tenant_id: string }>(
        "SELECT participation_retention_tenant_ids($1) AS tenant_id",
        [90],
      );
      expect(new Set(result.rows.map((row) => row.tenant_id))).toEqual(
        new Set([alpha.tenantId, beta.tenantId]),
      );
    });

    it("deletes only due receipts, leaving ballots and the registry intact", async () => {
      const alpha = await seedTenant(pool, randomUUID(), "91 days", "89 days");
      const beta = await seedTenant(
        pool,
        randomUUID(),
        "90 days 1 hour",
        "90 days - 1 hour",
      );

      const sweep = await runParticipationRetentionSweep({
        pool,
        retentionDays: 90,
        logger,
      });
      expect(sweep).toEqual({ tenants: 2, deleted: 2 });

      expect(await receiptHashes(pool, alpha.tenantId)).toEqual([
        alpha.keptReceiptHash,
      ]);
      expect(await receiptHashes(pool, beta.tenantId)).toEqual([
        beta.keptReceiptHash,
      ]);
      for (const tenant of [alpha, beta]) {
        expect(await countRows(pool, tenant.tenantId, "ballots")).toBe(1);
        expect(await countRows(pool, tenant.tenantId, "voter_registry")).toBe(1);
      }

      // Idempotent: a second sweep finds nothing due.
      const again = await runParticipationRetentionSweep({
        pool,
        retentionDays: 90,
        logger,
      });
      expect(again).toEqual({ tenants: 0, deleted: 0 });
    });

    it("loop sweeps on its interval until stopped", async () => {
      const alpha = await seedTenant(pool, randomUUID(), "91 days", "89 days");
      const loop = startParticipationRetentionLoop({
        pool,
        retentionDays: 90,
        intervalMs: 25,
        logger,
      });
      try {
        await vi.waitFor(
          async () => {
            expect(await receiptHashes(pool, alpha.tenantId)).toEqual([
              alpha.keptReceiptHash,
            ]);
          },
          { timeout: 5_000, interval: 25 },
        );
      } finally {
        await loop.stop();
      }
    });
  },
);
