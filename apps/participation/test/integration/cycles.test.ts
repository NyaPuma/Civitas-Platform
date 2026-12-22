import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("participation cycles", () => {
  let test: ParticipationTestApp;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp();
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

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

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

  async function createCycle(
    token = adminToken,
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; status: string; version: number }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(token),
      payload: cyclePayload(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; status: string; version: number };
  }

  function transition(
    id: string,
    action: string,
    expectedVersion: number,
    token = adminToken,
  ) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${id}/transition`,
      headers: auth(token),
      payload: { action, expectedVersion },
    });
  }

  it("creates a cycle as a tenant admin and rejects a viewer", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: cyclePayload(),
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().status).toBe("draft");
    const denied = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: { ...auth(viewerToken), "content-type": "application/json" },
      payload: cyclePayload(),
    });
    expect(denied.statusCode).toBe(403);
  });

  it("does not let an operator manage or publish a cycle", async () => {
    const deniedCreate = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(operatorToken),
      payload: cyclePayload(),
    });
    expect(deniedCreate.statusCode).toBe(403);

    const cycle = await createCycle();
    const deniedPublish = await transition(
      cycle.id,
      "publish",
      1,
      operatorToken,
    );
    expect(deniedPublish.statusCode).toBe(403);
  });

  it("requires the publish permission for publishing transitions", async () => {
    const cycle = await createCycle();
    const manageOnly = await tokenFor(test.keys, test.alpha, [
      "participation:read",
      "participation:manage",
    ]);
    const publishOnly = await tokenFor(test.keys, test.alpha, [
      "participation:read",
      "participation:publish",
    ]);
    expect((await transition(cycle.id, "publish", 1, manageOnly)).statusCode).toBe(
      403,
    );
    const published = await transition(cycle.id, "publish", 1, publishOnly);
    expect(published.statusCode).toBe(200);
    expect(published.json().status).toBe("submission");
  });

  it("rejects an invalid transition and a stale version", async () => {
    const cycle = await createCycle();
    const invalid = await transition(cycle.id, "open_voting", 1);
    expect(invalid.statusCode).toBe(409);

    const published = await transition(cycle.id, "publish", 1);
    expect(published.statusCode).toBe(200);
    expect(published.json().status).toBe("submission");
    expect(published.json().version).toBe(2);

    const stale = await transition(cycle.id, "close_submission", 1);
    expect(stale.statusCode).toBe(409);

    const closed = await transition(cycle.id, "close_submission", 2);
    expect(closed.statusCode).toBe(200);
    expect(closed.json().status).toBe("review");
  });

  it("updates a cycle with optimistic concurrency", async () => {
    const cycle = await createCycle();
    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/participation/cycles/${cycle.id}`,
      headers: auth(adminToken),
      payload: { name: "OP 2027 revised", expectedVersion: 1 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().name).toBe("OP 2027 revised");
    expect(updated.json().version).toBe(2);

    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/participation/cycles/${cycle.id}`,
      headers: auth(adminToken),
      payload: { name: "OP 2027 stale", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("rejects an inconsistent window", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(adminToken),
      payload: cyclePayload({ minProposalCents: 900_000 }),
    });
    expect(response.statusCode).toBe(400);
  });

  it("never returns another tenant's cycle", async () => {
    const cycle = await createCycle();
    const read = await test.built.app.inject({
      method: "GET",
      url: `/participation/cycles/${cycle.id}`,
      headers: auth(betaToken),
    });
    expect(read.statusCode).toBe(404);

    const update = await test.built.app.inject({
      method: "PATCH",
      url: `/participation/cycles/${cycle.id}`,
      headers: auth(betaToken),
      payload: { name: "Hijacked cycle", expectedVersion: 1 },
    });
    expect(update.statusCode).toBe(404);

    const move = await transition(cycle.id, "publish", 1, betaToken);
    expect(move.statusCode).toBe(404);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/participation/cycles",
      headers: auth(betaToken),
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
  });
});
