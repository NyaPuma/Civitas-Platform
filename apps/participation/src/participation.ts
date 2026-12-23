import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  BudgetCycle,
  BudgetCycleStatus,
  CreateBudgetCycleRequest,
  CycleTransitionAction,
  PublicBudgetCycle,
  UpdateBudgetCycleRequest,
} from "@civitas/contracts";
import { DEFAULT_BALLOT_LIMIT, nextCycleStatus, validateCycleWindow } from "@civitas/contracts";
import { randomUUID } from "node:crypto";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";

const COLUMNS = `id, name, description, year, budget_cents, min_proposal_cents,
                  max_proposal_cents, submission_opens_at, submission_closes_at,
                  review_closes_at, voting_opens_at, voting_closes_at,
                  ballot_limit, status, version, created_at, updated_at`;

interface BudgetCycleRow {
  id: string;
  name: string;
  description: string | null;
  year: number;
  budget_cents: string;
  min_proposal_cents: string;
  max_proposal_cents: string;
  submission_opens_at: Date;
  submission_closes_at: Date;
  review_closes_at: Date;
  voting_opens_at: Date;
  voting_closes_at: Date;
  ballot_limit: number;
  status: BudgetCycleStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapCycle(row: BudgetCycleRow): BudgetCycle {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    year: row.year,
    budgetCents: Number(row.budget_cents),
    minProposalCents: Number(row.min_proposal_cents),
    maxProposalCents: Number(row.max_proposal_cents),
    submissionOpensAt: row.submission_opens_at.toISOString(),
    submissionClosesAt: row.submission_closes_at.toISOString(),
    reviewClosesAt: row.review_closes_at.toISOString(),
    votingOpensAt: row.voting_opens_at.toISOString(),
    votingClosesAt: row.voting_closes_at.toISOString(),
    ballotLimit: row.ballot_limit,
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function windowOf(row: BudgetCycleRow) {
  return {
    budgetCents: Number(row.budget_cents),
    minProposalCents: Number(row.min_proposal_cents),
    maxProposalCents: Number(row.max_proposal_cents),
    submissionOpensAt: row.submission_opens_at.toISOString(),
    submissionClosesAt: row.submission_closes_at.toISOString(),
    reviewClosesAt: row.review_closes_at.toISOString(),
    votingOpensAt: row.voting_opens_at.toISOString(),
    votingClosesAt: row.voting_closes_at.toISOString(),
  };
}

export async function listBudgetCycles(
  pool: Pool,
  context: TenantContext,
): Promise<BudgetCycle[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<BudgetCycleRow>(
      `SELECT ${COLUMNS} FROM budget_cycles
       WHERE tenant_id = $1
       ORDER BY year DESC, created_at DESC, id DESC
       LIMIT 200`,
      [context.tenantId],
    );
    return result.rows.map(mapCycle);
  });
}

interface PublicBudgetCycleRow {
  id: string;
  name: string;
  description: string | null;
  year: number;
  budget_cents: string;
  submission_opens_at: Date;
  submission_closes_at: Date;
  voting_opens_at: Date;
  voting_closes_at: Date;
  status: PublicBudgetCycle["status"];
}

const PUBLIC_COLUMNS = `id, name, description, year, budget_cents,
                        submission_opens_at, submission_closes_at,
                        voting_opens_at, voting_closes_at, status`;

function mapPublicCycle(row: PublicBudgetCycleRow): PublicBudgetCycle {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    year: row.year,
    budgetCents: Number(row.budget_cents),
    submissionOpensAt: row.submission_opens_at.toISOString(),
    submissionClosesAt: row.submission_closes_at.toISOString(),
    votingOpensAt: row.voting_opens_at.toISOString(),
    votingClosesAt: row.voting_closes_at.toISOString(),
    status: row.status,
  };
}

/**
 * Public read path: the tenant comes from the verified host only. Draft cycles
 * are staff-only, so they are filtered in SQL, not in the browser.
 */
export async function listPublicBudgetCycles(
  pool: Pool,
  tenantId: string,
): Promise<PublicBudgetCycle[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<PublicBudgetCycleRow>(
        `SELECT ${PUBLIC_COLUMNS} FROM budget_cycles
         WHERE tenant_id = $1 AND status <> 'draft'
         ORDER BY year DESC, submission_opens_at DESC, id
         LIMIT 100`,
        [tenantId],
      );
      return result.rows.map(mapPublicCycle);
    },
  );
}

/** Public read path for one cycle; drafts and other tenants' cycles 404. */
export async function getPublicBudgetCycle(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicBudgetCycle> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<PublicBudgetCycleRow>(
        `SELECT ${PUBLIC_COLUMNS} FROM budget_cycles
         WHERE id = $1 AND tenant_id = $2 AND status <> 'draft'`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Budget cycle not found");
      return mapPublicCycle(row);
    },
  );
}

export async function getBudgetCycle(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<BudgetCycle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<BudgetCycleRow>(
      `SELECT ${COLUMNS} FROM budget_cycles WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Budget cycle not found");
    return mapCycle(row);
  });
}

export async function createBudgetCycle(
  pool: Pool,
  context: TenantContext,
  input: CreateBudgetCycleRequest,
): Promise<BudgetCycle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<BudgetCycleRow>(
      `INSERT INTO budget_cycles
         (tenant_id, name, description, year, budget_cents, min_proposal_cents,
          max_proposal_cents, submission_opens_at, submission_closes_at,
          review_closes_at, voting_opens_at, voting_closes_at, ballot_limit,
          created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.name,
        input.description ?? null,
        input.year,
        input.budgetCents,
        input.minProposalCents,
        input.maxProposalCents,
        input.submissionOpensAt,
        input.submissionClosesAt,
        input.reviewClosesAt,
        input.votingOpensAt,
        input.votingClosesAt,
        input.ballotLimit ?? DEFAULT_BALLOT_LIMIT,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Budget cycle insert returned no row");
    return mapCycle(row);
  });
}

export async function updateBudgetCycle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateBudgetCycleRequest,
): Promise<BudgetCycle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<BudgetCycleRow>(
      `SELECT ${COLUMNS} FROM budget_cycles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Budget cycle not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Budget cycle was modified by another request");
    }
    const currentWindow = windowOf(current);
    const merged = {
      name: input.name ?? current.name,
      description: input.description ?? current.description,
      year: input.year ?? current.year,
      budgetCents: input.budgetCents ?? currentWindow.budgetCents,
      minProposalCents:
        input.minProposalCents ?? currentWindow.minProposalCents,
      maxProposalCents:
        input.maxProposalCents ?? currentWindow.maxProposalCents,
      submissionOpensAt:
        input.submissionOpensAt ?? currentWindow.submissionOpensAt,
      submissionClosesAt:
        input.submissionClosesAt ?? currentWindow.submissionClosesAt,
      reviewClosesAt: input.reviewClosesAt ?? currentWindow.reviewClosesAt,
      votingOpensAt: input.votingOpensAt ?? currentWindow.votingOpensAt,
      votingClosesAt: input.votingClosesAt ?? currentWindow.votingClosesAt,
      ballotLimit: input.ballotLimit ?? current.ballot_limit,
    };
    const errors = validateCycleWindow(merged);
    if (errors.length > 0) {
      throw new BadRequestError("Invalid budget cycle configuration", errors);
    }
    const result = await client.query<BudgetCycleRow>(
      `UPDATE budget_cycles
       SET name = $3, description = $4, year = $5, budget_cents = $6,
           min_proposal_cents = $7, max_proposal_cents = $8,
           submission_opens_at = $9, submission_closes_at = $10,
           review_closes_at = $11, voting_opens_at = $12,
           voting_closes_at = $13, ballot_limit = $14,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        merged.name,
        merged.description,
        merged.year,
        merged.budgetCents,
        merged.minProposalCents,
        merged.maxProposalCents,
        merged.submissionOpensAt,
        merged.submissionClosesAt,
        merged.reviewClosesAt,
        merged.votingOpensAt,
        merged.votingClosesAt,
        merged.ballotLimit,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Budget cycle was modified by another request");
    return mapCycle(row);
  });
}

export async function transitionBudgetCycle(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: { action: CycleTransitionAction; expectedVersion: number },
): Promise<BudgetCycle> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<BudgetCycleRow>(
      `SELECT ${COLUMNS} FROM budget_cycles
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Budget cycle not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Budget cycle was modified by another request");
    }
    const errors = validateCycleWindow(windowOf(current));
    if (errors.length > 0) {
      throw new BadRequestError("Budget cycle configuration is invalid", errors);
    }
    let target: BudgetCycleStatus;
    try {
      target = nextCycleStatus(current.status, input.action);
    } catch {
      throw new ConflictError(
        `Invalid cycle transition: ${current.status} cannot ${input.action}`,
      );
    }
    const result = await client.query<BudgetCycleRow>(
      `UPDATE budget_cycles
       SET status = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId, target],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Budget cycle was modified by another request");
    const eventType =
      input.action === "publish"
        ? "participation.cycle.published"
        : input.action === "open_voting"
          ? "participation.voting.opened"
          : input.action === "close_voting"
            ? "participation.voting.closed"
            : null;
    if (eventType) {
      // Staff hint only: identifiers and the new state, never proposal text.
      const event = {
        eventType,
        tenantId: context.tenantId,
        actorId: context.userId,
        cycleId: id,
        status: target,
        correlationId: randomUUID(),
        occurredAt: new Date().toISOString(),
      };
      await client.query(
        "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
        [context.tenantId, eventType, event],
      );
    }
    return mapCycle(row);
  });
}
