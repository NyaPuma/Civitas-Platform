import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction } from "@civitas/db";
import {
  eventEnvelopeSchema,
  permissionsForRole,
} from "@civitas/contracts";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
} from "../helpers.ts";
import { isEligible } from "../../src/eligibility.ts";
import { hashEligibilityKey } from "../../src/voter-identity.ts";

const PEPPER = "test-eligibility-pepper";

describe.skipIf(!integrationEnabled)("voter eligibility registry", () => {
  let test: ParticipationTestApp;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let betaToken: string;
  let noReadToken: string;

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    // Fixture identity wins inside the factory, but the full OIDC set is
    // present so the configured claim (nif) and pepper thread through like
    // a real deployment; the import API hashes with them either way.
    test = await createParticipationTestApp({
      allowFixtureIdentity: true,
      voterOidc: {
        issuer: "https://idp.test",
        audience: "participation-test",
        jwksUrl: "https://idp.test/jwks",
        authUrl: "https://idp.test/authorize",
        tokenUrl: "https://idp.test/token",
        clientId: "participation-test",
        clientSecret: "test-client-secret",
        redirectUri: "https://app.test/voter/callback",
        eligibilityClaim: "nif",
        hashPepper: PEPPER,
      },
    });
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
    noReadToken = await tokenFor(test.keys, test.alpha, []);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  const cyclePayload = {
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
  };

  async function createCycle(status = "draft"): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: cyclePayload,
    });
    expect(response.statusCode).toBe(201);
    const cycle = response.json() as { id: string };
    if (status !== "draft") {
      await withTenantTransaction(
        test.built.pool,
        { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
        async (client) => {
          await client.query(
            "UPDATE budget_cycles SET status = $2 WHERE id = $1",
            [cycle.id, status],
          );
        },
      );
    }
    return cycle.id;
  }

  function importRoll(cycleId: string, identifiers: string[], token = adminToken) {
    return test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycleId}/eligibility/imports`,
      headers: { ...auth(token), "content-type": "application/json" },
      payload: { identifiers },
    });
  }

  function summary(cycleId: string, token = adminToken) {
    return test.built.app.inject({
      method: "GET",
      url: `/participation/cycles/${cycleId}/eligibility`,
      headers: auth(token),
    });
  }

  interface EligibilityRow {
    id: string;
    tenant_id: string;
    cycle_id: string;
    key_hash: string;
    batch_id: string;
    created_at: Date;
  }

  async function eligibilityRows(cycleId: string): Promise<EligibilityRow[]> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<EligibilityRow>(
            "SELECT * FROM voter_eligibility WHERE cycle_id = $1 ORDER BY created_at, id",
            [cycleId],
          )
        ).rows,
    );
  }

  async function outboxEvents() {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ event_type: string; payload: Record<string, unknown> }>(
            "SELECT event_type, payload FROM outbox ORDER BY occurred_at, id",
          )
        ).rows,
    );
  }

  it("stores only peppered hashes, never the raw identifiers", async () => {
    const cycleId = await createCycle();
    const response = await importRoll(cycleId, ["123456789", "987 654 321"]);
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      batchId: string;
      inserted: number;
      duplicates: number;
    };
    expect(body).toMatchObject({ inserted: 2, duplicates: 0 });
    expect(body.batchId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(body)).not.toContain("123456789");
    expect(JSON.stringify(body)).not.toContain("987654321");

    const rows = await eligibilityRows(cycleId);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.batch_id)).toEqual([body.batchId, body.batchId]);
    expect(rows.map((row) => row.key_hash).sort()).toEqual(
      [
        hashEligibilityKey("nif", "123456789", PEPPER),
        hashEligibilityKey("nif", "987654321", PEPPER),
      ].sort(),
    );
    for (const row of rows) {
      expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/);
    }
    const raw = JSON.stringify(rows);
    expect(raw).not.toContain("123456789");
    expect(raw).not.toContain("987654321");
    expect(raw).not.toContain("987 654 321");

    // The Task 3 lookup: a hashed key is eligible, an unknown one is not.
    await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) => {
        expect(
          await isEligible(
            client,
            test.alpha.tenantId,
            cycleId,
            hashEligibilityKey("nif", "123 456 789", PEPPER),
          ),
        ).toBe(true);
        expect(
          await isEligible(
            client,
            test.alpha.tenantId,
            cycleId,
            hashEligibilityKey("nif", "111222333", PEPPER),
          ),
        ).toBe(false);
        expect(
          await isEligible(
            client,
            test.beta.tenantId,
            cycleId,
            hashEligibilityKey("nif", "123456789", PEPPER),
          ),
        ).toBe(false);
      },
    );
  });

  it("dedupes by normalized key within a batch and against earlier imports", async () => {
    const cycleId = await createCycle();

    const first = await importRoll(cycleId, ["123 456 789", "123456789"]);
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ inserted: 1, duplicates: 1 });

    const second = await importRoll(cycleId, ["123456789", "987654321"]);
    expect(second.statusCode).toBe(201);
    expect(second.json()).toMatchObject({ inserted: 1, duplicates: 1 });

    const third = await importRoll(cycleId, ["123 456 789", "987 654 321"]);
    expect(third.statusCode).toBe(201);
    expect(third.json()).toMatchObject({ inserted: 0, duplicates: 2 });

    expect(await eligibilityRows(cycleId)).toHaveLength(2);
  });

  it("requires participation:manage to import and participation:read to summarize", async () => {
    const cycleId = await createCycle();
    expect((await importRoll(cycleId, ["123456789"], viewerToken)).statusCode).toBe(403);
    expect((await importRoll(cycleId, ["123456789"], operatorToken)).statusCode).toBe(403);
    expect(await eligibilityRows(cycleId)).toHaveLength(0);

    expect((await importRoll(cycleId, ["123456789"])).statusCode).toBe(201);
    expect((await summary(cycleId, viewerToken)).statusCode).toBe(200);
    expect((await summary(cycleId, operatorToken)).statusCode).toBe(200);
    expect((await summary(cycleId, noReadToken)).statusCode).toBe(403);
  });

  it("answers 404 for a foreign or unknown cycle and imports nothing", async () => {
    const cycleId = await createCycle();
    expect((await importRoll(cycleId, ["123456789"], betaToken)).statusCode).toBe(404);
    expect((await summary(cycleId, betaToken)).statusCode).toBe(404);

    const unknown = randomUUID();
    expect((await importRoll(unknown, ["123456789"])).statusCode).toBe(404);
    expect((await summary(unknown)).statusCode).toBe(404);

    expect(await eligibilityRows(cycleId)).toHaveLength(0);
    expect(await outboxEvents()).toHaveLength(0);
  });

  it("is importable in any cycle state, including draft and voting", async () => {
    for (const status of ["draft", "submission", "review", "voting", "closed", "published"]) {
      const cycleId = await createCycle(status);
      const response = await importRoll(cycleId, ["123456789"]);
      expect(response.statusCode, status).toBe(201);
      expect(response.json()).toMatchObject({ inserted: 1, duplicates: 0 });
    }
  });

  it("summarizes counts per batch only, with no hash or identifier fields", async () => {
    const cycleId = await createCycle();
    const first = await importRoll(cycleId, ["123456789", "987654321"]);
    const firstBody = first.json() as { batchId: string };
    const second = await importRoll(cycleId, ["111222333"]);
    const secondBody = second.json() as { batchId: string };

    const response = await summary(cycleId, viewerToken);
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      total: number;
      batches: { batchId: string; count: number; createdAt: string }[];
    };
    expect(body.total).toBe(3);
    expect(body.batches).toHaveLength(2);
    expect(body.batches[0]).toMatchObject({ batchId: firstBody.batchId, count: 2 });
    expect(body.batches[1]).toMatchObject({ batchId: secondBody.batchId, count: 1 });
    for (const batch of body.batches) {
      expect(Object.keys(batch).sort()).toEqual(["batchId", "count", "createdAt"]);
      expect(typeof batch.createdAt).toBe("string");
    }
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("key_hash");
    expect(raw).not.toContain("keyHash");
    expect(raw).not.toContain("123456789");
    expect(raw).not.toContain(hashEligibilityKey("nif", "123456789", PEPPER));
  });

  it("emits exactly one counts-only outbox event per import", async () => {
    const cycleId = await createCycle();
    const response = await importRoll(cycleId, ["123 456 789", "123456789"]);
    expect(response.statusCode).toBe(201);
    const { batchId } = response.json() as { batchId: string };

    let events = await outboxEvents();
    expect(events).toHaveLength(1);
    expect(events[0]!.event_type).toBe("participation.eligibility.imported");
    expect(eventEnvelopeSchema.parse(events[0]!.payload)).toMatchObject({
      eventType: "participation.eligibility.imported",
      tenantId: test.alpha.tenantId,
      aggregate: { type: "budget_cycle", id: cycleId },
      data: {
        tenantId: test.alpha.tenantId,
        cycleId,
        batchId,
        inserted: 1,
        duplicates: 1,
      },
    });
    const raw = JSON.stringify(events[0]!.payload);
    expect(raw).not.toContain("123456789");
    expect(raw).not.toContain("123 456 789");
    expect(raw).not.toContain(hashEligibilityKey("nif", "123456789", PEPPER));
    expect(raw).not.toContain(PEPPER);

    const again = await importRoll(cycleId, ["123456789"]);
    expect(again.statusCode).toBe(201);
    events = await outboxEvents();
    expect(events).toHaveLength(2);
    expect(events[1]!.event_type).toBe("participation.eligibility.imported");
  });

  it("rejects out-of-bounds import payloads", async () => {
    const cycleId = await createCycle();
    expect((await importRoll(cycleId, [])).statusCode).toBe(400);
    expect((await importRoll(cycleId, [""])).statusCode).toBe(400);
    expect((await importRoll(cycleId, ["1".repeat(201)])).statusCode).toBe(400);
    expect(
      (await importRoll(cycleId, Array.from({ length: 5001 }, () => "123456789")))
        .statusCode,
    ).toBe(400);
    expect(await eligibilityRows(cycleId)).toHaveLength(0);
    expect(await outboxEvents()).toHaveLength(0);

    // Passes the length bounds but normalizes to nothing for the nif claim:
    // it must not mint a hash of the empty key.
    const empty = await importRoll(cycleId, ["---"]);
    expect(empty.statusCode).toBe(201);
    expect(empty.json()).toMatchObject({ inserted: 0, duplicates: 1 });
    expect(await eligibilityRows(cycleId)).toHaveLength(0);
  });

  it("fails closed without a hash pepper instead of storing raw identifiers", async () => {
    const cycleId = await createCycle();
    const unpeppered = await createParticipationTestApp({
      allowFixtureIdentity: true,
    });
    try {
      const token = await tokenFor(
        unpeppered.keys,
        test.alpha,
        [...permissionsForRole("tenant_admin")],
      );
      const response = await unpeppered.built.app.inject({
        method: "POST",
        url: `/participation/cycles/${cycleId}/eligibility/imports`,
        headers: { ...auth(token), "content-type": "application/json" },
        payload: { identifiers: ["123456789"] },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe("voting_unavailable");
    } finally {
      await unpeppered.built.app.close();
    }
    expect(await eligibilityRows(cycleId)).toHaveLength(0);
    expect(await outboxEvents()).toHaveLength(0);
  });
});
