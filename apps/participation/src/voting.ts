import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  CastBallotRequest,
  CastBallotResponse,
  PublicBudgetCycle,
  ResultSnapshot,
  ResultTallyEntry,
  VoterAssertionRequest,
  VoterAssertionResponse,
  VotingState,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import type { RedisClient } from "@civitas/service-kit";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@civitas/service-kit";
import {
  VotingUnavailableError,
  type VoterIdentityProvider,
} from "./voter-identity.ts";

/** A verified assertion is a short-lived, single-use proof. */
export const NONCE_TTL_SECONDS = 300;
const NONCE_KEY_PREFIX = "participation:nonce:";

/** 409: the nonce was already used, expired or belongs to another cycle. */
export class NonceInvalidError extends AppError {
  constructor() {
    super(
      "nonce_invalid",
      409,
      "The voting session expired or was already used",
    );
  }
}

/** 409: this subject already has a registry row for the cycle. */
export class DuplicateBallotError extends AppError {
  constructor() {
    super(
      "ballot_duplicate",
      409,
      "This voter has already cast a ballot in this cycle",
    );
  }
}

export interface NoncePayload {
  tenantId: string;
  cycleId: string;
  subjectHash: string;
}

export interface NonceStore {
  issue(payload: NoncePayload): Promise<{ nonce: string; expiresAt: string }>;
  consume(nonce: string): Promise<NoncePayload | null>;
}

/**
 * Single-use nonce in Redis. Consumption is one atomic GETDEL, so two
 * concurrent requests can never both redeem the same nonce.
 */
export function createNonceStore(redis: RedisClient | null): NonceStore {
  return {
    async issue(payload) {
      if (!redis) throw new VotingUnavailableError();
      const nonce = randomBytes(32).toString("base64url");
      await redis.set(`${NONCE_KEY_PREFIX}${nonce}`, JSON.stringify(payload), {
        EX: NONCE_TTL_SECONDS,
      });
      return {
        nonce,
        expiresAt: new Date(
          Date.now() + NONCE_TTL_SECONDS * 1000,
        ).toISOString(),
      };
    },
    async consume(nonce) {
      if (!redis) throw new VotingUnavailableError();
      const raw = await redis.getDel(`${NONCE_KEY_PREFIX}${nonce}`);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as NoncePayload;
      } catch {
        return null;
      }
    },
  };
}

/** The registry stores only a pseudonymous hash of the provider subject. */
export function subjectHash(subject: string): string {
  return createHash("sha256").update(subject).digest("hex");
}

function systemScope(tenantId: string) {
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

interface VotingCycleRow {
  id: string;
  status: PublicBudgetCycle["status"];
  ballot_limit: number;
  voting_opens_at: Date;
  voting_closes_at: Date;
}

/**
 * Server-derived voting availability for the cycle page. `votingEnabled` is
 * exactly "a provider is configured and the cycle is in voting", so the
 * browser never has to read environment configuration.
 */
export async function getVotingState(
  pool: Pool,
  tenantId: string,
  cycleId: string,
  providerConfigured: boolean,
): Promise<VotingState> {
  return withTenantTransaction(pool, systemScope(tenantId), async (client) => {
    const result = await client.query<VotingCycleRow>(
      `SELECT id, status, ballot_limit, voting_opens_at, voting_closes_at
       FROM budget_cycles
       WHERE id = $1 AND tenant_id = $2 AND status <> 'draft'`,
      [cycleId, tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Budget cycle not found");
    return {
      cycleId: row.id,
      status: row.status,
      votingEnabled: providerConfigured && row.status === "voting",
      ballotLimit: row.ballot_limit,
      votingOpensAt: row.voting_opens_at.toISOString(),
      votingClosesAt: row.voting_closes_at.toISOString(),
    };
  });
}

/**
 * Verifies the citizen assertion and returns a nonce bound to the host
 * tenant, the open voting cycle and the subject hash. The provider decides
 * who the voter is; this service decides whether a cycle is open.
 */
export async function issueVoterNonce(
  pool: Pool,
  provider: VoterIdentityProvider,
  nonceStore: NonceStore,
  tenantId: string,
  input: VoterAssertionRequest,
): Promise<VoterAssertionResponse> {
  const cycle = await withTenantTransaction(
    pool,
    systemScope(tenantId),
    async (client) => {
      const result = await client.query<{ id: string }>(
        `SELECT id FROM budget_cycles
         WHERE tenant_id = $1 AND status = 'voting'
           AND ($2::uuid IS NULL OR id = $2)
         ORDER BY id
         LIMIT 2`,
        [tenantId, input.cycleId ?? null],
      );
      // Unknown, foreign, closed or ambiguous cycles all answer the same.
      if (result.rows.length !== 1) {
        throw new ConflictError("Voting is not open for this cycle");
      }
      return result.rows[0]!;
    },
  );

  const identity = await provider.verify(input.assertion, cycle.id);
  if (!identity.eligible) {
    throw new ForbiddenError("Voter is not eligible for this cycle");
  }
  return nonceStore.issue({
    tenantId,
    cycleId: cycle.id,
    subjectHash: subjectHash(identity.subject),
  });
}

/**
 * Casts one ballot. The nonce is consumed before the transaction; inside it
 * the registry insert (unique on cycle + subject) and the ballot write commit
 * together, so a duplicate or concurrent attempt leaves no ballot behind.
 * The ballot has no voter reference and the receipt carries no choices.
 */
export async function castBallot(
  pool: Pool,
  nonceStore: NonceStore,
  tenantId: string,
  cycleId: string,
  input: CastBallotRequest,
): Promise<CastBallotResponse> {
  const nonce = await nonceStore.consume(input.nonce);
  if (!nonce || nonce.tenantId !== tenantId || nonce.cycleId !== cycleId) {
    throw new NonceInvalidError();
  }

  return withTenantTransaction(pool, systemScope(tenantId), async (client) => {
    const cycleResult = await client.query<{
      status: PublicBudgetCycle["status"];
      ballot_limit: number;
    }>(
      `SELECT status, ballot_limit FROM budget_cycles
       WHERE id = $1 AND tenant_id = $2
       FOR SHARE`,
      [cycleId, tenantId],
    );
    const cycle = cycleResult.rows[0];
    if (!cycle) throw new NotFoundError("Budget cycle not found");
    if (cycle.status !== "voting") {
      throw new ConflictError("Voting is not open for this cycle");
    }

    if (new Set(input.choices).size !== input.choices.length) {
      throw new AppError(
        "invalid_request",
        400,
        "Ballot choices must be unique",
      );
    }
    if (input.choices.length > cycle.ballot_limit) {
      throw new AppError(
        "invalid_request",
        400,
        `A ballot approves at most ${cycle.ballot_limit} proposals`,
      );
    }
    const proposals = await client.query<{ id: string }>(
      `SELECT id FROM proposals
       WHERE tenant_id = $1 AND cycle_id = $2 AND status = 'published'
         AND id = ANY($3::uuid[])`,
      [tenantId, cycleId, input.choices],
    );
    if (proposals.rowCount !== input.choices.length) {
      throw new AppError(
        "invalid_request",
        400,
        "Every choice must be a published proposal of this cycle",
      );
    }

    try {
      await client.query(
        `INSERT INTO voter_registry (tenant_id, cycle_id, subject_hash)
         VALUES ($1, $2, $3)`,
        [tenantId, cycleId, nonce.subjectHash],
      );
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new DuplicateBallotError();
      }
      throw error;
    }

    const ballot = await client.query<{ id: string; cast_at: Date }>(
      `INSERT INTO ballots (tenant_id, cycle_id, choices)
       VALUES ($1, $2, $3::jsonb)
       RETURNING id, cast_at`,
      [tenantId, cycleId, JSON.stringify(input.choices)],
    );
    const row = ballot.rows[0];
    if (!row) throw new Error("Ballot insert returned no row");
    const receiptHash = createHash("sha256")
      .update(`${row.id}:${randomUUID()}`)
      .digest("hex");
    await client.query(
      `INSERT INTO ballot_receipts (tenant_id, cycle_id, receipt_hash)
       VALUES ($1, $2, $3)`,
      [tenantId, cycleId, receiptHash],
    );
    return { receiptHash, castAt: row.cast_at.toISOString() };
  });
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

/**
 * Recomputes the tally from the retained ballots, ordered by proposal id.
 * The latest snapshot is authoritative: an existing snapshot that the
 * recomputation does not reproduce exactly fails closed instead of being
 * overwritten.
 */
export async function recomputeResults(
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

    const ballotCount = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM ballots
       WHERE tenant_id = $1 AND cycle_id = $2`,
      [context.tenantId, cycleId],
    );
    const tally = await client.query<{ proposal_id: string; votes: number }>(
      `SELECT choice.value AS proposal_id, count(*)::int AS votes
       FROM ballots b
       CROSS JOIN LATERAL jsonb_array_elements_text(b.choices) AS choice(value)
       WHERE b.tenant_id = $1 AND b.cycle_id = $2
       GROUP BY choice.value
       ORDER BY choice.value`,
      [context.tenantId, cycleId],
    );
    const entries: ResultTallyEntry[] = tally.rows.map((row) => ({
      proposalId: row.proposal_id,
      votes: row.votes,
    }));
    const payload = {
      cycleId,
      ballotCount: ballotCount.rows[0]?.count ?? 0,
      tally: entries,
    };

    const existing = await client.query<{
      payload: typeof payload;
      created_at: Date;
    }>(
      `SELECT payload, created_at FROM result_snapshots
       WHERE tenant_id = $1 AND cycle_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [context.tenantId, cycleId],
    );
    const snapshot = existing.rows[0];
    if (snapshot) {
      if (!isDeepStrictEqual(snapshot.payload, payload)) {
        throw new ConflictError(
          "Recomputed results do not match the stored snapshot",
        );
      }
      return { ...payload, createdAt: snapshot.created_at.toISOString() };
    }
    const inserted = await client.query<{ created_at: Date }>(
      `INSERT INTO result_snapshots (tenant_id, cycle_id, payload)
       VALUES ($1, $2, $3::jsonb)
       RETURNING created_at`,
      [context.tenantId, cycleId, JSON.stringify(payload)],
    );
    const createdAt = inserted.rows[0]?.created_at;
    if (!createdAt) throw new Error("Result snapshot insert returned no row");
    return { ...payload, createdAt: createdAt.toISOString() };
  });
}
