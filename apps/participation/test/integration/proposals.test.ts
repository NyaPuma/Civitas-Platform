import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import { permissionsForRole } from "@civitas/contracts";
import type { HostTenant } from "@civitas/tenancy";
import {
  createParticipationTestApp,
  integrationEnabled,
  migrateParticipationTestDatabase,
  newTenantFixture,
  resetParticipationTestDatabase,
  tokenFor,
  type ParticipationTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("public proposals", () => {
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let test: ParticipationTestApp;
  let adminToken = "";

  // Host is the only tenant source on the public path; the resolver stands in
  // for identity, with one suspended host and unknown hosts failing closed.
  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (host === "alpha.test") {
      return { tenantId: alpha.tenantId, status: "active", name: "Alpha" };
    }
    if (host === "beta.test") {
      return { tenantId: beta.tenantId, status: "active", name: "Beta" };
    }
    if (host === "suspended.test") {
      return { tenantId: alpha.tenantId, status: "suspended" };
    }
    return null;
  };

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({
      // Burst capacity is max(5, limit/6): 5 per IP and 10 per tenant, so a
      // single IP is rejected before any extra insert while a rotated
      // X-Forwarded-For still runs into the shared tenant cap.
      publicProposalRateLimitPerMinute: 6,
      publicProposalGlobalRateLimitPerMinute: 60,
      resolveTenant,
    });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
    // Fresh tenants per test isolate the shared Redis buckets between tests.
    alpha = newTenantFixture();
    beta = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  const auth = (token: string) => ({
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

  async function createCycle(
    token = adminToken,
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; year: number; status: string; version: number }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(token),
      payload: cyclePayload(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      id: string;
      year: number;
      status: string;
      version: number;
    };
  }

  async function openCycle(
    token = adminToken,
  ): Promise<{ id: string; year: number; status: string; version: number }> {
    const cycle = await createCycle(token);
    const response = await test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${cycle.id}/transition`,
      headers: auth(token),
      payload: { action: "publish", expectedVersion: cycle.version },
    });
    expect(response.statusCode).toBe(200);
    return response.json() as {
      id: string;
      year: number;
      status: string;
      version: number;
    };
  }

  const proposalPayload = (cycleId: string, overrides: Record<string, unknown> = {}) => ({
    cycleId,
    title: "More trees on the riverside avenue",
    description:
      "Plant native trees along the riverside avenue so the walkway has shade in summer.",
    category: "environment",
    ...overrides,
  });

  function submit(
    host: string,
    payload: Record<string, unknown>,
    options: { ip?: string; forwardedFor?: string } = {},
  ) {
    return test.built.app.inject({
      method: "POST",
      url: "/public/proposals",
      headers: {
        host,
        ...(options.forwardedFor
          ? { "x-forwarded-for": options.forwardedFor }
          : {}),
      },
      remoteAddress: options.ip,
      payload,
    });
  }

  function publicGet(url: string, host: string) {
    return test.built.app.inject({ method: "GET", url, headers: { host } });
  }

  interface StoredProposal {
    id: string;
    reference: string;
    status: string;
    created_by: string;
    title: string;
    cycle_id: string;
  }

  async function proposalsFor(tenant: TenantFixture): Promise<StoredProposal[]> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) =>
        (
          await client.query<StoredProposal>(
            `SELECT id, reference, status, created_by, title, cycle_id
             FROM proposals ORDER BY reference`,
          )
        ).rows,
    );
  }

  async function setStatus(
    tenant: TenantFixture,
    id: string,
    status: string,
  ): Promise<void> {
    await withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        await client.query("UPDATE proposals SET status = $2 WHERE id = $1", [
          id,
          status,
        ]);
      },
    );
  }

  it("accepts an anonymous proposal and hides it until it is published", async () => {
    const cycle = await openCycle();
    const response = await submit("alpha.test", proposalPayload(cycle.id));
    expect(response.statusCode).toBe(201);
    const body = response.json() as { reference: string };
    expect(body.reference).toMatch(new RegExp(`^PB-${cycle.year}-\\d+$`));

    const rows = await proposalsFor(alpha);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reference: body.reference,
      status: "submitted",
      created_by: SYSTEM_ACTOR_ID,
      title: "More trees on the riverside avenue",
    });
    expect(await proposalsFor(beta)).toHaveLength(0);

    // A submitted proposal is staff-only on both public paths.
    expect(
      ((await publicGet("/public/proposals", "alpha.test")).json() as {
        items: unknown[];
      }).items,
    ).toEqual([]);
    expect(
      (await publicGet(`/public/proposals/${rows[0]!.id}`, "alpha.test"))
        .statusCode,
    ).toBe(404);

    await setStatus(alpha, rows[0]!.id, "published");

    const list = await publicGet("/public/proposals", "alpha.test");
    expect(list.statusCode).toBe(200);
    const items = (list.json() as { items: Array<{ id: string }> }).items;
    expect(items.map((item) => item.id)).toEqual([rows[0]!.id]);

    const detail = await publicGet(`/public/proposals/${rows[0]!.id}`, "alpha.test");
    expect(detail.statusCode).toBe(200);
    const proposal = detail.json() as Record<string, unknown>;
    expect(Object.keys(proposal).sort()).toEqual(
      [
        "category",
        "cycleId",
        "description",
        "estimatedCostCents",
        "geometry",
        "id",
        "reference",
        "revised",
        "status",
        "submittedAt",
        "title",
      ].sort(),
    );
    expect(proposal).toMatchObject({
      id: rows[0]!.id,
      reference: body.reference,
      cycleId: cycle.id,
      category: "environment",
      status: "published",
      geometry: null,
      estimatedCostCents: null,
    });
    expect(JSON.stringify(proposal)).not.toContain("created_by");
    expect(proposal).not.toHaveProperty("createdBy");
    expect(proposal).not.toHaveProperty("version");
    expect(proposal).not.toHaveProperty("tenantId");
  });

  it("numbers references from a sequence per tenant", async () => {
    const alphaCycle = await openCycle();
    const betaToken = await tokenFor(test.keys, beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
    const betaCycle = await openCycle(betaToken);

    const first = await submit("alpha.test", proposalPayload(alphaCycle.id));
    const second = await submit("alpha.test", proposalPayload(alphaCycle.id));
    const otherTenant = await submit("beta.test", proposalPayload(betaCycle.id));
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(otherTenant.statusCode).toBe(201);
    expect((first.json() as { reference: string }).reference).toBe(
      `PB-${alphaCycle.year}-1`,
    );
    expect((second.json() as { reference: string }).reference).toBe(
      `PB-${alphaCycle.year}-2`,
    );
    // One tenant's sequence never leaks into another tenant's numbering.
    expect((otherTenant.json() as { reference: string }).reference).toBe(
      `PB-${betaCycle.year}-1`,
    );
  });

  it("gives concurrent submissions distinct references", async () => {
    const cycle = await openCycle();
    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        submit("alpha.test", proposalPayload(cycle.id), {
          ip: `203.0.113.${50 + index}`,
        }),
      ),
    );
    expect(responses.map((response) => response.statusCode)).toEqual(
      Array(5).fill(201),
    );
    const references = responses.map(
      (response) => (response.json() as { reference: string }).reference,
    );
    expect(new Set(references).size).toBe(5);
    for (const reference of references) {
      expect(reference).toMatch(new RegExp(`^PB-${cycle.year}-\\d+$`));
    }
    expect(await proposalsFor(alpha)).toHaveLength(5);
  });

  it("rate limits a burst per tenant and IP before any extra insert", async () => {
    const cycle = await openCycle();
    const ip = "203.0.113.13";
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await submit("alpha.test", proposalPayload(cycle.id), { ip });
      statuses.push(response.statusCode);
    }
    expect(statuses).toContain(429);
    const created = statuses.filter((status) => status === 201);
    expect(created.length).toBeLessThan(8);
    // Exactly the accepted requests produced rows; the 429s wrote nothing.
    expect(await proposalsFor(alpha)).toHaveLength(created.length);
  });

  it("caps a burst that rotates x-forwarded-for at the tenant-wide limit", async () => {
    const cycle = await openCycle();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 15; attempt += 1) {
      // Only the rightmost hop is the address the trusted proxy saw.
      const response = await submit("alpha.test", proposalPayload(cycle.id), {
        ip: `203.0.113.${100 + attempt}`,
        forwardedFor: `198.51.100.1, 203.0.113.${100 + attempt}`,
      });
      statuses.push(response.statusCode);
    }
    expect(statuses).toContain(429);
    const created = statuses.filter((status) => status === 201).length;
    expect(created).toBeLessThan(15);
    expect(await proposalsFor(alpha)).toHaveLength(created);
  });

  it("silently drops a filled honeypot with a success-shaped response", async () => {
    const cycle = await openCycle();
    const response = await submit("alpha.test", {
      ...proposalPayload(cycle.id),
      honeypot: "https://spam.example.invalid",
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { reference: string }).reference).toBeTruthy();
    expect(await proposalsFor(alpha)).toHaveLength(0);
  });

  it("fails closed for unknown and suspended hosts", async () => {
    const cycle = await openCycle();
    for (const host of ["unknown.test", "suspended.test"]) {
      const response = await submit(host, proposalPayload(cycle.id));
      expect(response.statusCode, host).toBe(404);
    }
    expect(await proposalsFor(alpha)).toHaveLength(0);
  });

  it("never exposes an unpublished or rejected proposal", async () => {
    const cycle = await openCycle();
    const response = await submit("alpha.test", proposalPayload(cycle.id));
    expect(response.statusCode).toBe(201);
    const [row] = await proposalsFor(alpha);
    for (const status of ["submitted", "under_review", "needs_info", "approved", "rejected"]) {
      await setStatus(alpha, row!.id, status);
      expect(
        (await publicGet(`/public/proposals/${row!.id}`, "alpha.test")).statusCode,
        status,
      ).toBe(404);
      const list = await publicGet("/public/proposals", "alpha.test");
      expect((list.json() as { items: unknown[] }).items, status).toEqual([]);
    }
  });

  it("never serves another tenant's proposal", async () => {
    const cycle = await openCycle();
    const response = await submit("alpha.test", proposalPayload(cycle.id));
    expect(response.statusCode).toBe(201);
    const [row] = await proposalsFor(alpha);
    await setStatus(alpha, row!.id, "published");

    expect(
      (await publicGet(`/public/proposals/${row!.id}`, "beta.test")).statusCode,
    ).toBe(404);
    expect(
      ((await publicGet("/public/proposals", "beta.test")).json() as {
        items: unknown[];
      }).items,
    ).toEqual([]);

    // A cycle id from another tenant is not accepted either.
    const betaToken = await tokenFor(test.keys, beta, [
      ...permissionsForRole("tenant_admin"),
    ]);
    const betaCycle = await openCycle(betaToken);
    const crossTenant = await submit(
      "alpha.test",
      proposalPayload(betaCycle.id),
    );
    expect(crossTenant.statusCode).toBe(404);
  });

  it("rejects a submission when the cycle is not open", async () => {
    const draft = await createCycle();
    const response = await submit("alpha.test", proposalPayload(draft.id));
    expect(response.statusCode).toBe(409);
    expect(await proposalsFor(alpha)).toHaveLength(0);
  });

  it("rejects malformed submissions with 400 and writes nothing", async () => {
    const cycle = await openCycle();
    const cases = [
      proposalPayload(cycle.id, { title: "no" }),
      proposalPayload(cycle.id, { description: "too short" }),
      proposalPayload(cycle.id, { category: "not-a-category" }),
      proposalPayload("not-a-uuid"),
      { title: "Missing cycle", description: "A description long enough to pass.", category: "other" },
    ];
    for (const payload of cases) {
      const response = await submit("alpha.test", payload);
      expect(response.statusCode).toBe(400);
    }
    expect(await proposalsFor(alpha)).toHaveLength(0);
  });

  it("filters the published list by cycle", async () => {
    const first = await openCycle();
    const second = await openCycle();
    await submit("alpha.test", proposalPayload(first.id));
    await submit("alpha.test", proposalPayload(second.id));
    for (const row of await proposalsFor(alpha)) {
      await setStatus(alpha, row.id, "published");
    }

    const all = await publicGet("/public/proposals", "alpha.test");
    expect((all.json() as { items: unknown[] }).items).toHaveLength(2);

    const filtered = await publicGet(
      `/public/proposals?cycleId=${second.id}`,
      "alpha.test",
    );
    expect(filtered.statusCode).toBe(200);
    const items = (filtered.json() as { items: Array<{ cycleId: string }> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]!.cycleId).toBe(second.id);
  });
});
