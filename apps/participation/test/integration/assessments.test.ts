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
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("proposal evaluation board", () => {
  let test: ParticipationTestApp;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let betaToken: string;

  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (host === "alpha.test" && test) {
      return { tenantId: test.alpha.tenantId, status: "active", name: "Alpha" };
    }
    return null;
  };

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({ resolveTenant });
    adminToken = await tokenFor(test.keys, test.alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
    operatorToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("operator")],
      "operator",
    );
    viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      [...permissionsForRole("viewer")],
      "viewer",
    );
    betaToken = await tokenFor(test.keys, test.beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token: string) => ({
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  });

  const cyclePayload = () => ({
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
  });

  interface SeededProposal {
    id: string;
    reference: string;
    version: number;
    title: string;
  }

  let referenceSequence = 0;

  /**
   * A proposal exactly as the anonymous submission leaves it, written
   * directly so the quota of the public route does not shape these tests.
   */
  async function seedProposal(
    title = "More trees on the riverside avenue",
    token = adminToken,
  ): Promise<SeededProposal> {
    const cycleResponse = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(token),
      payload: cyclePayload(),
    });
    expect(cycleResponse.statusCode).toBe(201);
    const cycle = cycleResponse.json() as { id: string };
    referenceSequence += 1;
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        const result = await client.query<SeededProposal>(
          `INSERT INTO proposals
             (tenant_id, cycle_id, reference, title, description, category, created_by)
           VALUES ($1, $2, $3, $4, $5, 'environment', $6)
           RETURNING id, reference, version, title`,
          [
            test.alpha.tenantId,
            cycle.id,
            `PB-2027-${referenceSequence}`,
            title,
            "Plant native trees along the riverside avenue so the walkway has shade in summer.",
            test.alpha.userId,
          ],
        );
        return result.rows[0]!;
      },
    );
  }

  function list(token = adminToken, query = "") {
    return test.built.app.inject({
      method: "GET",
      url: `/participation/proposals${query}`,
      headers: auth(token),
    });
  }

  function detail(id: string, token = adminToken) {
    return test.built.app.inject({
      method: "GET",
      url: `/participation/proposals/${id}`,
      headers: auth(token),
    });
  }

  function assess(
    id: string,
    token: string,
    payload: Record<string, unknown> = {},
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/proposals/${id}/assessments`,
      headers: auth(token),
      payload: {
        feasibility: "feasible",
        eligibility: "eligible",
        decision: "approve",
        ...payload,
      },
    });
  }

  function move(
    id: string,
    status: string,
    expectedVersion: number,
    token = adminToken,
    reason = "Technical review",
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/proposals/${id}/status`,
      headers: auth(token),
      payload: { status, expectedVersion, reason },
    });
  }

  function edit(
    id: string,
    token: string,
    payload: Record<string, unknown>,
  ) {
    return test.built.app.inject({
      method: "PATCH",
      url: `/participation/proposals/${id}`,
      headers: auth(token),
      payload,
    });
  }

  function linkDocument(id: string, token: string, documentId: string) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/proposals/${id}/documents`,
      headers: auth(token),
      payload: { documentId },
    });
  }

  function publish(id: string, token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/proposals/${id}/publish`,
      headers: { authorization: `Bearer ${token}` },
    });
  }

  function publicGet(url: string) {
    return test.built.app.inject({
      method: "GET",
      url,
      headers: { host: "alpha.test" },
    });
  }

  it("lets an operator assess and triage but not publish", async () => {
    const proposal = await seedProposal();
    const assessed = await assess(proposal.id, operatorToken, {
      estimatedCostCents: 250_000,
      internalNotes: "Feasible with the parks team",
    });
    expect(assessed.statusCode).toBe(201);
    expect(assessed.json()).toMatchObject({
      proposalId: proposal.id,
      assessorId: test.alpha.userId,
      feasibility: "feasible",
      eligibility: "eligible",
      decision: "approve",
      estimatedCostCents: 250_000,
      internalNotes: "Feasible with the parks team",
    });

    const review = await move(proposal.id, "under_review", 1, operatorToken);
    expect(review.statusCode).toBe(200);
    const approved = await move(proposal.id, "approved", 2, operatorToken);
    expect(approved.statusCode).toBe(200);

    const denied = await publish(proposal.id, operatorToken);
    expect(denied.statusCode).toBe(403);
    const deniedStatus = await move(proposal.id, "published", 3, operatorToken);
    expect(deniedStatus.statusCode).toBe(403);
    expect((await publish(proposal.id)).statusCode).toBe(200);
  });

  it("denies every staff write to a viewer", async () => {
    const proposal = await seedProposal();
    const responses = [
      await assess(proposal.id, viewerToken),
      await move(proposal.id, "under_review", 1, viewerToken),
      await edit(proposal.id, viewerToken, {
        title: "Viewer edit",
        reason: "Should never happen",
        expectedVersion: 1,
      }),
      await linkDocument(proposal.id, viewerToken, randomUUID()),
      await publish(proposal.id, viewerToken),
    ];
    for (const response of responses) {
      expect(response.statusCode).toBe(403);
    }
    // Reading the board is what a viewer's participation:read allows.
    expect((await list(viewerToken)).statusCode).toBe(200);
    expect((await detail(proposal.id, viewerToken)).statusCode).toBe(200);
  });

  it("keeps assessor identity and internal notes out of the public projection", async () => {
    const proposal = await seedProposal();
    await assess(proposal.id, operatorToken, {
      internalNotes: "Assessor-only note",
    });

    const staff = await detail(proposal.id);
    expect(staff.statusCode).toBe(200);
    const assessment = (
      staff.json() as { assessments: Array<Record<string, unknown>> }
    ).assessments[0]!;
    expect(assessment).toMatchObject({
      assessorId: test.alpha.userId,
      internalNotes: "Assessor-only note",
    });

    await move(proposal.id, "under_review", 1);
    await move(proposal.id, "approved", 2);
    expect((await publish(proposal.id)).statusCode).toBe(200);

    const publicDetail = await publicGet(`/public/proposals/${proposal.id}`);
    expect(publicDetail.statusCode).toBe(200);
    const body = publicDetail.json() as Record<string, unknown>;
    expect(body).not.toHaveProperty("assessments");
    expect(body).not.toHaveProperty("internalNotes");
    expect(body).not.toHaveProperty("assessorId");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("Assessor-only note");
    expect(serialized).not.toContain(test.alpha.userId);
  });

  it("validates every status transition", async () => {
    const proposal = await seedProposal();
    // submitted cannot jump straight to a decision.
    expect((await move(proposal.id, "approved", 1)).statusCode).toBe(409);
    expect((await move(proposal.id, "under_review", 1)).statusCode).toBe(200);
    expect((await move(proposal.id, "needs_info", 2)).statusCode).toBe(200);
    expect((await move(proposal.id, "under_review", 3)).statusCode).toBe(200);
    expect((await move(proposal.id, "rejected", 4)).statusCode).toBe(200);
    // rejected is terminal: no publication.
    expect((await move(proposal.id, "published", 5)).statusCode).toBe(409);
    expect((await publish(proposal.id)).statusCode).toBe(409);
  });

  it("keeps the citizen's original text in an append-only revision history", async () => {
    const proposal = await seedProposal();
    const edited = await edit(proposal.id, adminToken, {
      title: "Riverside trees, revised by staff",
      reason: "Wording clarified after the technical visit",
      expectedVersion: 1,
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({
      title: "Riverside trees, revised by staff",
      version: 2,
      revised: true,
    });

    const staff = await detail(proposal.id);
    const revisions = (
      staff.json() as { revisions: Array<Record<string, unknown>> }
    ).revisions;
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({
      title: proposal.title,
      editorId: test.alpha.userId,
      reason: "Wording clarified after the technical visit",
    });

    // A stale edit is rejected instead of clobbering the newer text.
    const stale = await edit(proposal.id, adminToken, {
      title: "Stale overwrite",
      reason: "Stale attempt",
      expectedVersion: 1,
    });
    expect(stale.statusCode).toBe(409);

    // The history cannot be rewritten, not even by a tenant transaction.
    await expect(
      withTenantTransaction(
        test.built.pool,
        { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
        async (client) => {
          await client.query("UPDATE proposal_revisions SET reason = 'tampered'");
        },
      ),
    ).rejects.toThrow(/append-only/);

    await move(proposal.id, "under_review", 2);
    await move(proposal.id, "approved", 3);
    expect((await publish(proposal.id)).statusCode).toBe(200);
    const publicDetail = await publicGet(`/public/proposals/${proposal.id}`);
    expect(publicDetail.statusCode).toBe(200);
    expect(publicDetail.json()).toMatchObject({
      title: "Riverside trees, revised by staff",
      revised: true,
    });
  });

  it("publishes an approved proposal and keeps a rejected one private", async () => {
    const approved = await seedProposal();
    await move(approved.id, "under_review", 1);
    await move(approved.id, "approved", 2);
    const published = await publish(approved.id);
    expect(published.statusCode).toBe(200);
    expect(published.json()).toMatchObject({
      status: "published",
      version: 4,
    });

    const publicDetail = await publicGet(`/public/proposals/${approved.id}`);
    expect(publicDetail.statusCode).toBe(200);
    expect(publicDetail.json()).toMatchObject({ revised: false });
    const publicList = await publicGet("/public/proposals");
    expect(
      (publicList.json() as { items: Array<{ id: string }> }).items.map(
        (item) => item.id,
      ),
    ).toContain(approved.id);

    const rejected = await seedProposal("A proposal that will be rejected");
    await move(rejected.id, "under_review", 1);
    await move(rejected.id, "rejected", 2);
    expect((await publicGet(`/public/proposals/${rejected.id}`)).statusCode).toBe(
      404,
    );
    const listAfter = await publicGet("/public/proposals");
    expect(
      (listAfter.json() as { items: Array<{ id: string }> }).items.map(
        (item) => item.id,
      ),
    ).not.toContain(rejected.id);
  });

  it("rejects a stale version on status and edit", async () => {
    const proposal = await seedProposal();
    expect((await move(proposal.id, "under_review", 1)).statusCode).toBe(200);
    const staleStatus = await move(proposal.id, "approved", 1);
    expect(staleStatus.statusCode).toBe(409);
    expect((await move(proposal.id, "approved", 2)).statusCode).toBe(200);

    const staleEdit = await edit(proposal.id, adminToken, {
      title: "Stale edit",
      reason: "Stale attempt",
      expectedVersion: 1,
    });
    expect(staleEdit.statusCode).toBe(409);
  });

  it("never returns another tenant's proposal", async () => {
    const proposal = await seedProposal();
    const responses = [
      await detail(proposal.id, betaToken),
      await assess(proposal.id, betaToken),
      await move(proposal.id, "under_review", 1, betaToken),
      await edit(proposal.id, betaToken, {
        title: "Cross-tenant edit",
        reason: "Cross-tenant attempt",
        expectedVersion: 1,
      }),
      await linkDocument(proposal.id, betaToken, randomUUID()),
      await publish(proposal.id, betaToken),
    ];
    for (const response of responses) {
      expect(response.statusCode).toBe(404);
    }
    const betaList = await list(betaToken);
    expect(betaList.statusCode).toBe(200);
    expect((betaList.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("links documents idempotently and records who linked them", async () => {
    const proposal = await seedProposal();
    const documentId = randomUUID();
    const linked = await linkDocument(proposal.id, adminToken, documentId);
    expect(linked.statusCode).toBe(201);
    expect(
      (linked.json() as { items: Array<Record<string, unknown>> }).items[0],
    ).toMatchObject({ documentId, linkedBy: test.alpha.userId });

    const again = await linkDocument(proposal.id, adminToken, documentId);
    expect(again.statusCode).toBe(201);
    expect(
      (again.json() as { items: unknown[] }).items,
    ).toHaveLength(1);
  });
});
