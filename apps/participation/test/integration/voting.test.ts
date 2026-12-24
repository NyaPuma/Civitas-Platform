import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction } from "@civitas/db";
import { permissionsForRole } from "@civitas/contracts";
import type { HostTenant } from "@civitas/tenancy";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("voting", () => {
  let test: ParticipationTestApp;
  let adminToken: string;

  // Hosts are the only tenant source on the public voting path.
  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (!test) return null;
    if (host === "alpha.test") {
      return { tenantId: test.alpha.tenantId, status: "active", name: "Alpha" };
    }
    if (host === "beta.test") {
      return { tenantId: test.beta.tenantId, status: "active", name: "Beta" };
    }
    return null;
  };

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({
      resolveTenant,
      allowFixtureIdentity: true,
    });
    adminToken = await tokenFor(test.keys, test.alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token = adminToken) => ({
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  });

  const cyclePayload = (overrides: Record<string, unknown> = {}) => ({
    name: "OP 2027",
    description: "Orçamento participativo",
    year: 2027,
    budgetCents: 10_000_000,
    minProposalCents: 100_000,
    maxProposalCents: 500_000,
    submissionOpensAt: "2027-01-01T00:00:00.000Z",
    submissionClosesAt: "2027-02-01T00:00:00.000Z",
    reviewClosesAt: "2027-02-15T00:00:00.000Z",
    votingOpensAt: "2027-03-01T00:00:00.000Z",
    votingClosesAt: "2027-03-31T00:00:00.000Z",
    ...overrides,
  });

  interface SeededCycle {
    id: string;
    ballotLimit: number;
    version: number;
  }

  /**
   * Creates a cycle and moves it to `status` directly: the transition graph is
   * covered by the cycle suite, and voting tests only need the state.
   */
  async function createCycle(
    options: {
      status?: string;
      ballotLimit?: number;
      token?: string;
      tenant?: TenantFixture;
    } = {},
  ): Promise<SeededCycle> {
    const tenant = options.tenant ?? test.alpha;
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(options.token ?? adminToken),
      payload: cyclePayload(
        options.ballotLimit === undefined
          ? {}
          : { ballotLimit: options.ballotLimit },
      ),
    });
    expect(response.statusCode).toBe(201);
    const cycle = response.json() as SeededCycle;
    const status = options.status ?? "voting";
    if (status !== "draft") {
      await withTenantTransaction(
        test.built.pool,
        { tenantId: tenant.tenantId, actorId: tenant.userId },
        async (client) => {
          await client.query(
            "UPDATE budget_cycles SET status = $2 WHERE id = $1",
            [cycle.id, status],
          );
        },
      );
    }
    return cycle;
  }

  /** A proposal in an arbitrary status, written like the submission would. */
  async function seedProposal(
    cycleId: string,
    status = "published",
  ): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO proposals
             (tenant_id, cycle_id, reference, title, description, category,
              created_by, status, published_at)
           VALUES ($1, $2, $3, $4, $5, 'environment', $6, $7,
                   CASE WHEN $7 = 'published' THEN now() END)
           RETURNING id`,
          [
            test.alpha.tenantId,
            cycleId,
            `PB-2027-${randomUUID().slice(0, 8)}`,
            "More trees on the riverside avenue",
            "Plant native trees along the riverside avenue so the walkway has shade.",
            test.alpha.userId,
            status,
          ],
        );
        return result.rows[0]!.id;
      },
    );
  }

  function assertVoter(subject: string, cycleId?: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "POST",
      url: "/voter/assertion",
      headers: { host, "content-type": "application/json" },
      payload: {
        assertion: `fixture:${subject}`,
        ...(cycleId ? { cycleId } : {}),
      },
    });
  }

  async function nonceFor(subject: string, cycleId: string): Promise<string> {
    const response = await assertVoter(subject, cycleId);
    expect(response.statusCode).toBe(200);
    return (response.json() as { nonce: string }).nonce;
  }

  function cast(
    nonce: string,
    choices: string[],
    cycleId: string,
    host = "alpha.test",
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/cycles/${cycleId}/ballots`,
      headers: { host, "content-type": "application/json" },
      payload: { nonce, choices },
    });
  }

  function votingState(cycleId: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/cycles/${cycleId}/voting`,
      headers: { host },
    });
  }

  function recompute(cycleId: string, token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycleId}/results/recompute`,
      headers: { authorization: `Bearer ${token}` },
    });
  }

  async function countRows(table: string): Promise<number> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM ${table}`,
        );
        return Number(result.rows[0]!.count);
      },
    );
  }

  async function columnsOf(table: string): Promise<string[]> {
    const result = await test.built.pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = $1 ORDER BY column_name`,
      [table],
    );
    return result.rows.map((row) => row.column_name);
  }

  it("exposes the voting state and the per-cycle ballot limit", async () => {
    const voting = await createCycle({ status: "voting", ballotLimit: 3 });
    const state = await votingState(voting.id);
    expect(state.statusCode).toBe(200);
    expect(state.json()).toMatchObject({
      cycleId: voting.id,
      status: "voting",
      votingEnabled: true,
      ballotLimit: 3,
    });

    const review = await createCycle({ status: "review" });
    expect((await votingState(review.id)).json().votingEnabled).toBe(false);

    const draft = await createCycle({ status: "draft" });
    expect((await votingState(draft.id)).statusCode).toBe(404);
  });

  it("consumes a nonce exactly once", async () => {
    const cycle = await createCycle();
    const proposal = await seedProposal(cycle.id);
    const nonce = await nonceFor("citizen-1", cycle.id);

    expect((await cast(nonce, [proposal], cycle.id)).statusCode).toBe(201);
    const replay = await cast(nonce, [proposal], cycle.id);
    expect(replay.statusCode).toBe(409);
    expect(replay.json().error.code).toBe("nonce_invalid");
    expect(await countRows("ballots")).toBe(1);
  });

  it("rejects a second ballot for the same subject", async () => {
    const cycle = await createCycle();
    const proposal = await seedProposal(cycle.id);

    const first = await cast(
      await nonceFor("citizen-1", cycle.id),
      [proposal],
      cycle.id,
    );
    expect(first.statusCode).toBe(201);
    const second = await cast(
      await nonceFor("citizen-1", cycle.id),
      [proposal],
      cycle.id,
    );
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("ballot_duplicate");
    expect(await countRows("ballots")).toBe(1);
    expect(await countRows("voter_registry")).toBe(1);
    expect(await countRows("ballot_receipts")).toBe(1);
  });

  it("produces exactly one ballot for concurrent casts of one subject", async () => {
    const cycle = await createCycle();
    const proposal = await seedProposal(cycle.id);
    const [firstNonce, secondNonce] = await Promise.all([
      nonceFor("citizen-1", cycle.id),
      nonceFor("citizen-1", cycle.id),
    ]);

    const results = await Promise.all([
      cast(firstNonce, [proposal], cycle.id),
      cast(secondNonce, [proposal], cycle.id),
    ]);
    expect(results.map((result) => result.statusCode).sort()).toEqual([
      201, 409,
    ]);
    expect(await countRows("ballots")).toBe(1);
    expect(await countRows("voter_registry")).toBe(1);
  });

  it("keeps ballots unlinkable and receipts free of choices", async () => {
    const cycle = await createCycle();
    const proposal = await seedProposal(cycle.id);
    const castResponse = await cast(
      await nonceFor("citizen-1", cycle.id),
      [proposal],
      cycle.id,
    );
    expect(castResponse.statusCode).toBe(201);
    const receiptHash = castResponse.json().receiptHash as string;
    expect(receiptHash).toMatch(/^[0-9a-f]{64}$/);

    expect(await columnsOf("ballots")).toEqual([
      "cast_at",
      "choices",
      "cycle_id",
      "id",
      "tenant_id",
    ]);
    expect(await columnsOf("voter_registry")).not.toContain("ballot_id");
    expect(await columnsOf("ballot_receipts")).not.toContain("choices");
    expect(await columnsOf("ballot_receipts")).not.toContain("ballot_id");

    const receipts = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (await client.query("SELECT * FROM ballot_receipts")).rows,
    );
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ receipt_hash: receiptHash });
    expect(JSON.stringify(receipts)).not.toContain(proposal);
    // Casting a ballot is never an audit or realtime event.
    expect(await countRows("outbox")).toBe(0);
  });

  it("accepts only unique published proposals of the cycle within the limit", async () => {
    const cycle = await createCycle({ ballotLimit: 2 });
    const published = await seedProposal(cycle.id);
    const unpublished = await seedProposal(cycle.id, "submitted");
    const otherCycle = await createCycle();
    const foreign = await seedProposal(otherCycle.id);
    const second = await seedProposal(cycle.id);
    const third = await seedProposal(cycle.id);

    expect(
      (await cast(await nonceFor("citizen-1", cycle.id), [published, published], cycle.id))
        .statusCode,
    ).toBe(400);
    expect(
      (await cast(await nonceFor("citizen-1", cycle.id), [unpublished], cycle.id))
        .statusCode,
    ).toBe(400);
    expect(
      (await cast(await nonceFor("citizen-1", cycle.id), [foreign], cycle.id))
        .statusCode,
    ).toBe(400);
    expect(
      (await cast(
        await nonceFor("citizen-1", cycle.id),
        [published, second, third],
        cycle.id,
      )).statusCode,
    ).toBe(400);
    expect(await countRows("ballots")).toBe(0);
  });

  it("binds the nonce to the cycle it was issued for", async () => {
    const cycle = await createCycle();
    const otherCycle = await createCycle();
    const proposal = await seedProposal(cycle.id);
    const nonce = await nonceFor("citizen-1", cycle.id);
    expect((await cast(nonce, [proposal], otherCycle.id)).statusCode).toBe(409);
  });

  it("rejects an ineligible voter and a cycle that is not voting", async () => {
    const cycle = await createCycle();
    const ineligible = await assertVoter("ineligible-citizen", cycle.id);
    expect(ineligible.statusCode).toBe(403);

    const review = await createCycle({ status: "review" });
    expect((await assertVoter("citizen-1", review.id)).statusCode).toBe(409);
  });

  it("recomputes a deterministic tally and fails closed when it drifts", async () => {
    const cycle = await createCycle();
    const first = await seedProposal(cycle.id);
    const second = await seedProposal(cycle.id);
    await seedProposal(cycle.id); // published with no votes

    await cast(await nonceFor("citizen-1", cycle.id), [first, second], cycle.id);
    await cast(await nonceFor("citizen-2", cycle.id), [second], cycle.id);

    const expected = [
      { proposalId: first, votes: 1 },
      { proposalId: second, votes: 2 },
    ].sort((left, right) => left.proposalId.localeCompare(right.proposalId));

    const firstRun = await recompute(cycle.id);
    expect(firstRun.statusCode).toBe(200);
    expect(firstRun.json()).toMatchObject({ cycleId: cycle.id, ballotCount: 2 });
    expect(firstRun.json().tally).toEqual(expected);

    const secondRun = await recompute(cycle.id);
    expect(secondRun.statusCode).toBe(200);
    expect(secondRun.json()).toEqual(firstRun.json());

    await cast(await nonceFor("citizen-3", cycle.id), [second], cycle.id);
    expect((await recompute(cycle.id)).statusCode).toBe(409);
  });

  it("requires participation:publish to recompute", async () => {
    const cycle = await createCycle();
    const viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("viewer")],
      "viewer",
    );
    expect((await recompute(cycle.id, viewerToken)).statusCode).toBe(403);
  });

  it("answers 404 for another tenant's cycle on every voting path", async () => {
    const betaToken = await tokenFor(test.keys, test.beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
    const betaCycle = await createCycle({
      token: betaToken,
      tenant: test.beta,
    });
    expect((await votingState(betaCycle.id)).statusCode).toBe(404);
    expect((await assertVoter("citizen-1", betaCycle.id)).statusCode).toBe(409);
    // The alpha admin can never tally another tenant's cycle.
    expect((await recompute(betaCycle.id)).statusCode).toBe(404);
  });

  it("disables every ballot endpoint when no provider is configured", async () => {
    const cycle = await createCycle();
    const proposal = await seedProposal(cycle.id);
    const disabled = await createParticipationTestApp({ resolveTenant });
    try {
      const state = await disabled.built.app.inject({
        method: "GET",
        url: `/cycles/${cycle.id}/voting`,
        headers: { host: "alpha.test" },
      });
      expect(state.statusCode).toBe(200);
      expect(state.json().votingEnabled).toBe(false);

      const assertion = await disabled.built.app.inject({
        method: "POST",
        url: "/voter/assertion",
        headers: { host: "alpha.test", "content-type": "application/json" },
        payload: { assertion: "fixture:citizen-1" },
      });
      expect(assertion.statusCode).toBe(503);
      expect(assertion.json().error.code).toBe("voting_unavailable");

      const ballot = await disabled.built.app.inject({
        method: "POST",
        url: `/cycles/${cycle.id}/ballots`,
        headers: { host: "alpha.test", "content-type": "application/json" },
        payload: { nonce: "a".repeat(43), choices: [proposal] },
      });
      expect(ballot.statusCode).toBe(503);
    } finally {
      await disabled.built.app.close();
    }
  });
});
