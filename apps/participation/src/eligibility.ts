import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "@civitas/db";
import { withTenantTransaction } from "@civitas/db";
import type {
  EligibilitySummary,
  ImportEligibilityResponse,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { NotFoundError } from "@civitas/service-kit";
import { buildParticipationEvent, insertParticipationEvent } from "./events.ts";
import {
  hashEligibilityKey,
  normalizeEligibilityKey,
  VotingUnavailableError,
} from "./voter-identity.ts";

/** Hashing identity threaded from the app config, like the voter provider. */
export interface EligibilityHashingConfig {
  claim: string;
  pepper: string;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

async function requireCycle(
  client: PoolClient,
  tenantId: string,
  cycleId: string,
): Promise<void> {
  const result = await client.query(
    "SELECT id FROM budget_cycles WHERE id = $1 AND tenant_id = $2",
    [cycleId, tenantId],
  );
  if (result.rowCount === 0) throw new NotFoundError("Budget cycle not found");
}

/**
 * Loads one roll batch for a cycle. Identifiers are normalized and hashed
 * before they touch the database; only hex HMACs, the batch id and the
 * counts are stored or emitted. A missing pepper fails closed (503) rather
 * than persisting weakly hashed identifiers. Any existing cycle state is
 * importable; unknown and foreign cycles answer the same 404.
 */
export async function importEligibility(
  pool: Pool,
  context: TenantContext,
  cycleId: string,
  identifiers: string[],
  correlationId: string,
  hashing: EligibilityHashingConfig,
): Promise<ImportEligibilityResponse> {
  const claim = hashing.claim?.trim() || "sub";
  if (!hashing.pepper?.trim()) throw new VotingUnavailableError();
  const hashes = [
    ...new Set(
      identifiers.flatMap((identifier) =>
        normalizeEligibilityKey(claim, identifier)
          ? [hashEligibilityKey(claim, identifier, hashing.pepper)]
          : [],
      ),
    ),
  ];

  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await requireCycle(client, context.tenantId, cycleId);
    const batchId = randomUUID();
    const inserted = await client.query(
      `INSERT INTO voter_eligibility (tenant_id, cycle_id, key_hash, batch_id)
       SELECT $1, $2, h, $3 FROM unnest($4::text[]) AS h
       ON CONFLICT (tenant_id, cycle_id, key_hash) DO NOTHING`,
      [context.tenantId, cycleId, batchId, hashes],
    );
    const insertedCount = inserted.rowCount ?? 0;
    const duplicates = identifiers.length - insertedCount;
    await insertParticipationEvent(
      client,
      buildParticipationEvent({
        eventType: "participation.eligibility.imported",
        tenantId: context.tenantId,
        actorId: context.userId,
        aggregateType: "budget_cycle",
        aggregateId: cycleId,
        correlationId,
        data: {
          tenantId: context.tenantId,
          cycleId,
          batchId,
          inserted: insertedCount,
          duplicates,
        },
      }),
    );
    return { batchId, inserted: insertedCount, duplicates };
  });
}

interface EligibilityBatchRow {
  batch_id: string;
  count: number;
  created_at: Date;
}

/** Counts per batch for one cycle; never identifiers or hashes. */
export async function countEligibility(
  pool: Pool,
  context: TenantContext,
  cycleId: string,
): Promise<EligibilitySummary> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    await requireCycle(client, context.tenantId, cycleId);
    const result = await client.query<EligibilityBatchRow>(
      `SELECT batch_id, count(*)::int AS count, min(created_at) AS created_at
       FROM voter_eligibility
       WHERE tenant_id = $1 AND cycle_id = $2
       GROUP BY batch_id
       ORDER BY min(created_at) ASC, batch_id ASC`,
      [context.tenantId, cycleId],
    );
    const batches = result.rows.map((row) => ({
      batchId: row.batch_id,
      count: row.count,
      createdAt: row.created_at.toISOString(),
    }));
    return {
      total: batches.reduce((sum, batch) => sum + batch.count, 0),
      batches,
    };
  });
}

/**
 * Registry lookup inside the caller's tenant transaction. `keyHash` is the
 * already-hashed eligibility key; the raw identifier never reaches SQL.
 */
export async function isEligible(
  client: PoolClient,
  tenantId: string,
  cycleId: string,
  keyHash: string,
): Promise<boolean> {
  const result = await client.query<{ eligible: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM voter_eligibility
       WHERE tenant_id = $1 AND cycle_id = $2 AND key_hash = $3
     ) AS eligible`,
    [tenantId, cycleId, keyHash],
  );
  return result.rows[0]?.eligible ?? false;
}
