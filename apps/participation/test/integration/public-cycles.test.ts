import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("public participation cycles", () => {
  const alpha = newTenantFixture();
  const beta = newTenantFixture();

  // The host is the only tenant source on the public path: the resolver stands
  // in for identity, with one suspended host and one unknown host.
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

  let test: ParticipationTestApp;
  let adminToken = "";

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({ resolveTenant });
    adminToken = await tokenFor(test.keys, alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });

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
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; status: string; version: number }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/participation/cycles",
      headers: auth(),
      payload: cyclePayload(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; status: string; version: number };
  }

  async function publishCycle(id: string, expectedVersion: number): Promise<void> {
    const response = await test.built.app.inject({
      method: "POST",
      url: `/participation/cycles/${id}/transition`,
      headers: auth(),
      payload: { action: "publish", expectedVersion },
    });
    expect(response.statusCode).toBe(200);
  }

  function publicGet(url: string, host: string) {
    return test.built.app.inject({
      method: "GET",
      url,
      headers: { host },
    });
  }

  it("rejects unknown and suspended hosts", async () => {
    for (const host of ["unknown.test", "suspended.test"]) {
      const response = await publicGet("/public/participation/cycles", host);
      expect(response.statusCode, host).toBe(404);
    }
    const noHost = await test.built.app.inject({
      method: "GET",
      url: "/public/participation/cycles",
      headers: { host: "unknown.test" },
    });
    expect(noHost.statusCode).toBe(404);
  });

  it("never lists or serves a draft cycle", async () => {
    const draft = await createCycle({ name: "Draft cycle" });
    const published = await createCycle({ name: "Published cycle" });
    await publishCycle(published.id, published.version);

    const list = await publicGet("/public/participation/cycles", "alpha.test");
    expect(list.statusCode).toBe(200);
    const body = list.json() as {
      tenantName: string;
      items: Array<{ id: string }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items.map((item) => item.id)).toEqual([published.id]);
    expect(JSON.stringify(body)).not.toContain("Draft cycle");

    expect(
      (await publicGet(`/public/participation/cycles/${draft.id}`, "alpha.test"))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await publicGet(
          `/public/participation/cycles/${published.id}`,
          "alpha.test",
        )
      ).statusCode,
    ).toBe(200);
  });

  it("returns only the public fields of a cycle", async () => {
    const cycle = await createCycle();
    await publishCycle(cycle.id, cycle.version);

    const response = await publicGet(
      `/public/participation/cycles/${cycle.id}`,
      "alpha.test",
    );
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        "budgetCents",
        "description",
        "id",
        "name",
        "status",
        "submissionClosesAt",
        "submissionOpensAt",
        "votingClosesAt",
        "votingOpensAt",
        "year",
      ].sort(),
    );
    expect(body.status).toBe("submission");
    expect(response.body).not.toContain("created_by");
    expect(body).not.toHaveProperty("createdBy");
    expect(body).not.toHaveProperty("version");
  });

  it("returns nothing for another tenant", async () => {
    const cycle = await createCycle();
    await publishCycle(cycle.id, cycle.version);

    const list = await publicGet("/public/participation/cycles", "beta.test");
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items).toEqual([]);

    const detail = await publicGet(
      `/public/participation/cycles/${cycle.id}`,
      "beta.test",
    );
    expect(detail.statusCode).toBe(404);
  });

  it("answers 404 for a malformed cycle id", async () => {
    const response = await publicGet(
      "/public/participation/cycles/not-a-uuid",
      "alpha.test",
    );
    expect(response.statusCode).toBe(404);
  });
});
