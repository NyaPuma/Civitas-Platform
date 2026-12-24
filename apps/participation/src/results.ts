import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import {
  allocateBudget,
  nextCycleStatus,
  type AllocationCandidate,
  type BudgetCycleStatus,
  type PublicResultSnapshot,
  type ResultAllocationEntry,
  type ResultSnapshot,
  type ResultTallyEntry,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";
import { buildParticipationEvent, insertParticipationEvent } from "./events.ts";

/** The stored snapshot minus its row timestamp. */
export type ResultSnapshotPayload = Omit<ResultSnapshot, "createdAt">;

interface CycleRow {
  id: string;
  budget_cents: string;
  status: BudgetCycleStatus;
  version: number;
  updated_at: Date;
}

interface EligibleProposalRow {
  id: string;
  reference: string;
  title: string;
  submitted_at: Date;
  effective_cost_cents: string | null;
}

interface SnapshotRow {
  payload: ResultSnapshotPayload;
  created_at: Date;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/**
 * Builds the snapshot payload from the retained ballots and the cycle's
 * eligible (published) proposals. The allocation cost is the latest
 * assessment's cost when it has one, otherwise the proposal's estimated
 * cost. The tally stays ordered by proposal id; the allocation carries its
 * own deterministic order. No voter or ballot detail enters the payload.
 */
export async function computeSnapshotPayload(
  client: PoolClient,
  tenantId: string,
  cycleId: string,
  budgetCents: number,
): Promise<ResultSnapshotPayload> {
  const ballotCount = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM ballots
     WHERE tenant_id = $1 AND cycle_id = $2`,
    [tenantId, cycleId],
  );
  const tally = await client.query<{ proposal_id: string; votes: number }>(
    `SELECT choice.value AS proposal_id, count(*)::int AS votes
     FROM ballots b
     CROSS JOIN LATERAL jsonb_array_elements_text(b.choices) AS choice(value)
     WHERE b.tenant_id = $1 AND b.cycle_id = $2
     GROUP BY choice.value
     ORDER BY choice.value`,
    [tenantId, cycleId],
  );
  const tallyEntries: ResultTallyEntry[] = tally.rows.map((row) => ({
    proposalId: row.proposal_id,
    votes: row.votes,
  }));
  const votesByProposal = new Map(
    tallyEntries.map((entry) => [entry.proposalId, entry.votes]),
  );

  const proposals = await client.query<EligibleProposalRow>(
    `SELECT p.id, p.reference, p.title, p.submitted_at,
            COALESCE(latest.estimated_cost_cents, p.estimated_cost_cents)
              AS effective_cost_cents
     FROM proposals p
     LEFT JOIN LATERAL (
       SELECT a.estimated_cost_cents
       FROM proposal_assessments a
       WHERE a.proposal_id = p.id AND a.tenant_id = p.tenant_id
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT 1
     ) latest ON true
     WHERE p.tenant_id = $1 AND p.cycle_id = $2 AND p.status = 'published'`,
    [tenantId, cycleId],
  );

  interface Candidate extends AllocationCandidate {
    title: string;
  }
  const candidates: Candidate[] = proposals.rows.map((row) => ({
    proposalId: row.id,
    reference: row.reference,
    title: row.title,
    estimatedCostCents:
      row.effective_cost_cents === null
        ? null
        : Number(row.effective_cost_cents),
    votes: votesByProposal.get(row.id) ?? 0,
    submittedAt: row.submitted_at.toISOString(),
  }));
  const allocation = allocateBudget(candidates, budgetCents);
  const selectedIds = new Set(
    allocation.selected.map((candidate) => candidate.proposalId),
  );
  const entries: ResultAllocationEntry[] = allocation.ordered.map(
    (candidate) => ({
      proposalId: candidate.proposalId,
      reference: candidate.reference,
      title: candidate.title,
      votes: candidate.votes,
      estimatedCostCents: candidate.estimatedCostCents,
      selected: selectedIds.has(candidate.proposalId),
    }),
  );
  return {
    cycleId,
    ballotCount: ballotCount.rows[0]?.count ?? 0,
    tally: tallyEntries,
    budgetCents,
    totalCents: allocation.totalCents,
    allocation: entries,
  };
}

async function latestSnapshot(
  client: PoolClient,
  tenantId: string,
  cycleId: string,
): Promise<SnapshotRow | null> {
  const existing = await client.query<SnapshotRow>(
    `SELECT payload, created_at FROM result_snapshots
     WHERE tenant_id = $1 AND cycle_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [tenantId, cycleId],
  );
  return existing.rows[0] ?? null;
}

async function selectCycleForUpdate(
  client: PoolClient,
  tenantId: string,
  cycleId: string,
): Promise<CycleRow> {
  const result = await client.query<CycleRow>(
    `SELECT id, budget_cents, status, version, updated_at
     FROM budget_cycles WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
    [cycleId, tenantId],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Budget cycle not found");
  return row;
}

function assertVersion(cycle: CycleRow, expectedVersion: number): void {
  if (cycle.version !== expectedVersion) {
    throw new ConflictError("Budget cycle was modified by another request");
  }
}

/**
 * Computes the allocation from the ballots and stores it as the latest
 * snapshot. The cycle version is consumed only when a new snapshot is
 * stored, so a stale caller loses instead of overwriting. Once results are
 * published the stored snapshot is authoritative: a recomputation that
 * disagrees fails closed.
 */
export async function computeResults(
  pool: Pool,
  context: TenantContext,
  cycleId: string,
  expectedVersion: number,
): Promise<{ snapshot: ResultSnapshot; created: boolean }> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const cycle = await selectCycleForUpdate(
      client,
      context.tenantId,
      cycleId,
    );
    assertVersion(cycle, expectedVersion);
    if (cycle.status !== "closed" && cycle.status !== "published") {
      throw new ConflictError(
        "Results can only be computed after voting closes",
      );
    }
    const payload = await computeSnapshotPayload(
      client,
      context.tenantId,
      cycleId,
      Number(cycle.budget_cents),
    );
    const existing = await latestSnapshot(client, context.tenantId, cycleId);
    if (existing) {
      if (isDeepStrictEqual(existing.payload, payload)) {
        return {
          snapshot: {
            ...existing.payload,
            createdAt: existing.created_at.toISOString(),
          },
          created: false,
        };
      }
      if (cycle.status === "published") {
        throw new ConflictError(
          "Recomputed results do not match the published snapshot",
        );
      }
    }
    const inserted = await client.query<{ created_at: Date }>(
      `INSERT INTO result_snapshots (tenant_id, cycle_id, payload)
       VALUES ($1, $2, $3::jsonb)
       RETURNING created_at`,
      [context.tenantId, cycleId, JSON.stringify(payload)],
    );
    const createdAt = inserted.rows[0]?.created_at;
    if (!createdAt) throw new Error("Result snapshot insert returned no row");
    await client.query(
      `UPDATE budget_cycles
       SET version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [cycleId, context.tenantId],
    );
    return { snapshot: { ...payload, createdAt: createdAt.toISOString() }, created: true };
  });
}

/**
 * Publishes the stored snapshot: the cycle moves closed -> published and a
 * hint event is recorded. Publication requires a stored snapshot that a
 * fresh recomputation still reproduces exactly.
 */
export async function publishResults(
  pool: Pool,
  context: TenantContext,
  cycleId: string,
  expectedVersion: number,
  correlationId: string,
): Promise<ResultSnapshot> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const cycle = await selectCycleForUpdate(
      client,
      context.tenantId,
      cycleId,
    );
    assertVersion(cycle, expectedVersion);
    let target: BudgetCycleStatus;
    try {
      target = nextCycleStatus(cycle.status, "publish_results");
    } catch {
      throw new ConflictError(
        `Invalid cycle transition: ${cycle.status} cannot publish_results`,
      );
    }
    const existing = await latestSnapshot(client, context.tenantId, cycleId);
    if (!existing) {
      throw new ConflictError(
        "Results must be computed before they can be published",
      );
    }
    const payload = await computeSnapshotPayload(
      client,
      context.tenantId,
      cycleId,
      Number(cycle.budget_cents),
    );
    if (!isDeepStrictEqual(existing.payload, payload)) {
      throw new ConflictError(
        "Recomputed results do not match the stored snapshot",
      );
    }
    await client.query(
      `UPDATE budget_cycles
       SET status = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2`,
      [cycleId, context.tenantId, target],
    );
    await insertParticipationEvent(
      client,
      buildParticipationEvent({
        eventType: "participation.results.published",
        tenantId: context.tenantId,
        actorId: context.userId,
        aggregateType: "budget_cycle",
        aggregateId: cycleId,
        aggregateVersion: cycle.version + 1,
        correlationId,
        data: { cycleId },
      }),
    );
    return {
      ...existing.payload,
      createdAt: existing.created_at.toISOString(),
    };
  });
}

/** Staff read of the latest stored snapshot; foreign cycles 404. */
export async function getStoredResults(
  pool: Pool,
  context: TenantContext,
  cycleId: string,
): Promise<ResultSnapshot> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const cycle = await client.query(
      `SELECT id FROM budget_cycles WHERE id = $1 AND tenant_id = $2`,
      [cycleId, context.tenantId],
    );
    if (cycle.rowCount === 0) throw new NotFoundError("Budget cycle not found");
    const existing = await latestSnapshot(client, context.tenantId, cycleId);
    if (!existing) throw new NotFoundError("Results not found");
    return {
      ...existing.payload,
      createdAt: existing.created_at.toISOString(),
    };
  });
}

/**
 * Public read path: only a published cycle with a stored snapshot answers,
 * everything else is the same 404. The projection carries the allocation
 * and aggregates only — no tally bookkeeping, ballots or voter data.
 */
export async function getPublicResults(
  pool: Pool,
  tenantId: string,
  cycleId: string,
): Promise<PublicResultSnapshot> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const cycle = await client.query<CycleRow>(
        `SELECT id, budget_cents, status, version, updated_at
         FROM budget_cycles
         WHERE id = $1 AND tenant_id = $2 AND status = 'published'`,
        [cycleId, tenantId],
      );
      const row = cycle.rows[0];
      if (!row) throw new NotFoundError("Results not found");
      const existing = await latestSnapshot(client, tenantId, cycleId);
      if (!existing) throw new NotFoundError("Results not found");
      return {
        cycleId: existing.payload.cycleId,
        ballotCount: existing.payload.ballotCount,
        budgetCents: existing.payload.budgetCents,
        totalCents: existing.payload.totalCents,
        allocation: existing.payload.allocation,
        publishedAt: row.updated_at.toISOString(),
      };
    },
  );
}
