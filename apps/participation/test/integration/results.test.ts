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

describe.skipIf(!integrationEnabled)("budget results", () => {
  let test: ParticipationTestApp;
  let adminToken: string;
  let manageToken: string;
  let publishToken: string;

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
    manageToken = await tokenFor(test.keys, test.alpha, [
      "participation:read",
      "participation:manage",
    ]);
    publishToken = await tokenFor(test.keys, test.alpha, [
      "participation:read",
      "participation:publish",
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

  async function createCycle(options: { tenant?: TenantFixture } = {}) {
    const tenant = options.tenant ?? test.alpha;
    const token =
      tenant === test.alpha
        ? adminToken
        : await tokenFor(test.keys, tenant, [
            ...permissionsForRole("tenant_admin"),
          ]);
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(token),
      payload: {
        name: "OP 2027",
        description: "Orçamento participativo",
        year: 2027,
        budgetCents: 1_000_000,
        minProposalCents: 100,
        maxProposalCents: 600_000,
        submissionOpensAt: "2027-01-01T00:00:00.000Z",
        submissionClosesAt: "2027-02-01T00:00:00.000Z",
        reviewClosesAt: "2027-02-15T00:00:00.000Z",
        votingOpensAt: "2027-03-01T00:00:00.000Z",
        votingClosesAt: "2027-03-31T00:00:00.000Z",
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number };
  }

  async function setCycleStatus(
    cycleId: string,
    status: string,
    tenant: TenantFixture = test.alpha,
  ): Promise<void> {
    await withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        await client.query(
          "UPDATE budget_cycles SET status = $2 WHERE id = $1",
          [cycleId, status],
        );
      },
    );
  }

  async function cycleVersion(cycleId: string): Promise<number> {
    const response = await test.built.app.inject({
      method: "GET",
      url: `/participation/cycles/${cycleId}`,
      headers: auth(),
    });
    expect(response.statusCode).toBe(200);
    return (response.json() as { version: number }).version;
  }

  interface SeedOptions {
    reference: string;
    costCents?: number | null;
    status?: string;
    submittedAt?: string;
    title?: string;
  }

  async function seedProposal(
    cycleId: string,
    options: SeedOptions,
  ): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO proposals
             (tenant_id, cycle_id, reference, title, description, category,
              estimated_cost_cents, created_by, status, published_at,
              submitted_at)
           VALUES ($1, $2, $3, $4, $5, 'environment', $6, $7, $8,
                   CASE WHEN $8 = 'published' THEN now() END, $9)
           RETURNING id`,
          [
            test.alpha.tenantId,
            cycleId,
            options.reference,
            options.title ?? "Riverside trees planting",
            "Plant native trees along the riverside avenue so the walkway has shade.",
            options.costCents ?? null,
            test.alpha.userId,
            options.status ?? "published",
            options.submittedAt ?? "2027-01-10T00:00:00.000Z",
          ],
        );
        return result.rows[0]!.id;
      },
    );
  }

  async function seedAssessment(
    proposalId: string,
    options: { costCents?: number | null; createdAt: string },
  ): Promise<void> {
    await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        await client.query(
          `INSERT INTO proposal_assessments
             (tenant_id, proposal_id, feasibility, eligibility,
              estimated_cost_cents, internal_notes, decision, assessor_id,
              created_at)
           VALUES ($1, $2, 'feasible', 'eligible', $3, 'internal only note',
                   'approve', $4, $5)`,
          [
            test.alpha.tenantId,
            proposalId,
            options.costCents ?? null,
            test.alpha.userId,
            options.createdAt,
          ],
        );
      },
    );
  }

  async function castBallots(
    cycleId: string,
    ballots: string[][],
  ): Promise<void> {
    for (const [index, choices] of ballots.entries()) {
      const assertion = await test.built.app.inject({
        method: "POST",
        url: "/voter/assertion",
        headers: { host: "alpha.test", "content-type": "application/json" },
        payload: { assertion: `fixture:citizen-${index + 1}`, cycleId },
      });
      expect(assertion.statusCode).toBe(200);
      const { nonce } = assertion.json() as { nonce: string };
      const cast = await test.built.app.inject({
        method: "POST",
        url: `/cycles/${cycleId}/ballots`,
        headers: { host: "alpha.test", "content-type": "application/json" },
        payload: { nonce, choices },
      });
      expect(cast.statusCode).toBe(201);
    }
  }

  function compute(cycleId: string, expectedVersion: number, token = manageToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycleId}/results`,
      headers: auth(token),
      payload: { expectedVersion },
    });
  }

  function publish(cycleId: string, expectedVersion: number, token = publishToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycleId}/results/publish`,
      headers: auth(token),
      payload: { expectedVersion },
    });
  }

  function publicResults(cycleId: string, host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: `/public/participation/cycles/${cycleId}/results`,
      headers: { host },
    });
  }

  /**
   * Budget €10,000. P1 uses its latest assessment cost (€4,000, not the
   * proposal's €9,000 nor the older assessment's €9,500), P2 falls back to
   * the proposal cost because its latest assessment has none, P3 no longer
   * fits after P1+P2, and P4 has no cost at all.
   */
  async function seedFundedCycle() {
    const cycle = await createCycle();
    await setCycleStatus(cycle.id, "voting");
    const p1 = await seedProposal(cycle.id, {
      reference: "PB-2027-1",
      costCents: 900_000,
      submittedAt: "2027-01-05T00:00:00.000Z",
    });
    const p2 = await seedProposal(cycle.id, {
      reference: "PB-2027-2",
      costCents: 500_000,
      submittedAt: "2027-01-06T00:00:00.000Z",
    });
    const p3 = await seedProposal(cycle.id, {
      reference: "PB-2027-3",
      costCents: 300_000,
      submittedAt: "2027-01-07T00:00:00.000Z",
    });
    const p4 = await seedProposal(cycle.id, {
      reference: "PB-2027-4",
      costCents: null,
      submittedAt: "2027-01-08T00:00:00.000Z",
    });
    const draft = await seedProposal(cycle.id, {
      reference: "PB-2027-5",
      costCents: 100,
      status: "submitted",
      title: "Unpublished draft idea",
    });
    await seedAssessment(p1, {
      costCents: 950_000,
      createdAt: "2027-02-01T00:00:00.000Z",
    });
    await seedAssessment(p1, {
      costCents: 400_000,
      createdAt: "2027-02-02T00:00:00.000Z",
    });
    await seedAssessment(p2, {
      costCents: 111_000,
      createdAt: "2027-02-01T00:00:00.000Z",
    });
    await seedAssessment(p2, {
      costCents: null,
      createdAt: "2027-02-02T00:00:00.000Z",
    });
    await castBallots(cycle.id, [
      [p1, p2, p3, p4],
      [p1, p2, p4],
      [p1, p4],
    ]);
    await setCycleStatus(cycle.id, "closed");
    return { cycle, p1, p2, p3, p4, draft };
  }

  it("allocates from the ballots with assessment costs and stores a snapshot", async () => {
    const { cycle, p1, p2, p3, p4, draft } = await seedFundedCycle();
    const version = await cycleVersion(cycle.id);

    const response = await compute(cycle.id, version);
    expect(response.statusCode).toBe(201);
    const snapshot = response.json();
    expect(snapshot).toMatchObject({
      cycleId: cycle.id,
      ballotCount: 3,
      budgetCents: 1_000_000,
      totalCents: 900_000,
    });
    expect(snapshot.allocation.map((entry: { proposalId: string }) => entry.proposalId)).toEqual([
      p1,
      p4,
      p2,
      p3,
    ]);
    expect(
      snapshot.allocation.filter((entry: { selected: boolean }) => entry.selected)
        .map((entry: { proposalId: string }) => entry.proposalId),
    ).toEqual([p1, p2]);
    expect(snapshot.allocation).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ proposalId: draft }),
      ]),
    );
    expect(snapshot.tally).toEqual(
      expect.arrayContaining([
        { proposalId: p1, votes: 3 },
        { proposalId: p4, votes: 3 },
      ]),
    );

    // Idempotent: computing again with the fresh version returns the same
    // snapshot instead of storing a second one.
    const again = await compute(cycle.id, await cycleVersion(cycle.id));
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(snapshot);
  });

  it("rejects stale versions, early computation and publishing without a snapshot", async () => {
    const open = await createCycle();
    await setCycleStatus(open.id, "voting");
    expect((await compute(open.id, open.version)).statusCode).toBe(409);

    const { cycle } = await seedFundedCycle();
    const version = await cycleVersion(cycle.id);
    expect((await compute(cycle.id, version + 5)).statusCode).toBe(409);
    expect((await publish(cycle.id, version)).statusCode).toBe(409);

    expect((await compute(cycle.id, version)).statusCode).toBe(201);
    // Computing stored a new snapshot, so the pre-compute version is stale.
    expect((await publish(cycle.id, version)).statusCode).toBe(409);
    expect(
      (await publish(cycle.id, await cycleVersion(cycle.id))).statusCode,
    ).toBe(200);
  });

  it("keeps the permissions separate: manage computes, publish publishes", async () => {
    const { cycle } = await seedFundedCycle();
    const version = await cycleVersion(cycle.id);
    const viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("viewer")],
      "viewer",
    );
    const operatorToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("operator")],
      "operator",
    );

    expect((await compute(cycle.id, version, viewerToken)).statusCode).toBe(403);
    expect((await compute(cycle.id, version, operatorToken)).statusCode).toBe(403);
    expect((await compute(cycle.id, version, publishToken)).statusCode).toBe(403);
    expect((await compute(cycle.id, version)).statusCode).toBe(201);

    const fresh = await cycleVersion(cycle.id);
    expect((await publish(cycle.id, fresh, manageToken)).statusCode).toBe(403);
    expect((await publish(cycle.id, fresh, viewerToken)).statusCode).toBe(403);
    expect((await publish(cycle.id, fresh)).statusCode).toBe(200);
  });

  it("publishes public results only after publication, without internal data", async () => {
    const { cycle, p1, draft } = await seedFundedCycle();
    const computed = await compute(cycle.id, await cycleVersion(cycle.id));
    expect(computed.statusCode).toBe(201);

    expect((await publicResults(cycle.id)).statusCode).toBe(404);

    const published = await publish(
      cycle.id,
      await cycleVersion(cycle.id),
    );
    expect(published.statusCode).toBe(200);

    const response = await publicResults(cycle.id);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(Object.keys(body).sort()).toEqual([
      "allocation",
      "ballotCount",
      "budgetCents",
      "cycleId",
      "publishedAt",
      "totalCents",
    ]);
    expect(body).toMatchObject({
      cycleId: cycle.id,
      ballotCount: 3,
      budgetCents: 1_000_000,
      totalCents: 900_000,
    });
    expect(body.allocation[0]).toMatchObject({
      proposalId: p1,
      votes: 3,
      estimatedCostCents: 400_000,
      selected: true,
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("internal only note");
    expect(raw).not.toContain(test.alpha.userId);
    expect(raw).not.toContain(draft);
    expect(raw).not.toContain("Unpublished draft idea");
    expect(raw).not.toContain("tally");
    expect(raw).not.toContain("subject_hash");

    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ event_type: string; payload: unknown }>(
            "SELECT event_type, payload FROM outbox",
          )
        ).rows,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event_type: "participation.results.published",
    });
    expect(JSON.stringify(events[0]!.payload)).not.toContain("internal only");
  });

  it("recomputes exactly the stored snapshot or fails closed", async () => {
    const { cycle, p3 } = await seedFundedCycle();
    const computed = await compute(cycle.id, await cycleVersion(cycle.id));
    expect(computed.statusCode).toBe(201);
    expect(
      (await publish(cycle.id, await cycleVersion(cycle.id))).statusCode,
    ).toBe(200);

    const recomputed = await test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycle.id}/results/recompute`,
      headers: { authorization: `Bearer ${publishToken}` },
    });
    expect(recomputed.statusCode).toBe(200);
    expect(recomputed.json()).toEqual(computed.json());

    // A late ballot (written directly) must drift the recomputation.
    await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        await client.query(
          `INSERT INTO ballots (tenant_id, cycle_id, choices)
           VALUES ($1, $2, $3::jsonb)`,
          [
            test.alpha.tenantId,
            cycle.id,
            JSON.stringify([p3, randomUUID()]),
          ],
        );
      },
    );
    const drifted = await test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycle.id}/results/recompute`,
      headers: { authorization: `Bearer ${publishToken}` },
    });
    expect(drifted.statusCode).toBe(409);
    expect(
      (await compute(cycle.id, await cycleVersion(cycle.id))).statusCode,
    ).toBe(409);
    // The published public snapshot is untouched by the drift.
    expect((await publicResults(cycle.id)).statusCode).toBe(200);
  });

  it("answers 404 to another tenant on staff and public paths", async () => {
    const { cycle } = await seedFundedCycle();
    expect((await compute(cycle.id, 1)).statusCode).toBe(201);
    expect(
      (await publish(cycle.id, await cycleVersion(cycle.id))).statusCode,
    ).toBe(200);

    const betaToken = await tokenFor(test.keys, test.beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
    expect((await compute(cycle.id, 1, betaToken)).statusCode).toBe(404);
    expect((await publish(cycle.id, 1, betaToken)).statusCode).toBe(404);
    expect((await publicResults(cycle.id, "beta.test")).statusCode).toBe(404);
    expect(
      (await publicResults(cycle.id, "unknown.test")).statusCode,
    ).toBe(404);
  });
});
