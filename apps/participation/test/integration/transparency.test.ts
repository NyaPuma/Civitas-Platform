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

describe.skipIf(!integrationEnabled)("transparency portal", () => {
  const alpha = newTenantFixture();
  const beta = newTenantFixture();

  const resolveTenant = async (host: string): Promise<HostTenant | null> => {
    if (host === "alpha.test") {
      return { tenantId: alpha.tenantId, status: "active", name: "Alpha" };
    }
    if (host === "beta.test") {
      return { tenantId: beta.tenantId, status: "active", name: "Beta" };
    }
    return null;
  };

  let test: ParticipationTestApp;
  let adminToken = "";
  let operatorToken = "";

  beforeAll(async () => {
    await migrateParticipationTestDatabase();
    test = await createParticipationTestApp({ resolveTenant });
    adminToken = await tokenFor(test.keys, alpha, [
      ...permissionsForRole("tenant_admin"),
    ]);
    operatorToken = await tokenFor(
      test.keys,
      alpha,
      [...permissionsForRole("operator")],
      "operator",
    );
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetParticipationTestDatabase();
  });

  const admin = () => ({ authorization: `Bearer ${adminToken}` });
  const operator = () => ({ authorization: `Bearer ${operatorToken}` });
  const host = (h: string) => ({ host: h });

  it("publishes contracts, KPIs and programme projects per tenant", async () => {
    const contract = await test.built.app.inject({
      method: "POST",
      url: "/participation/transparency/contracts",
      headers: admin(),
      payload: {
        title: "Road resurfacing",
        contractorName: "Acme Obras",
        procedureType: "public tender",
        amountCents: 123_456,
        status: "executing",
      },
    });
    expect(contract.statusCode).toBe(201);

    const indicator = await test.built.app.inject({
      method: "POST",
      url: "/participation/transparency/indicators",
      headers: admin(),
      payload: { code: "WATER-LOSS", name: "Water loss", unit: "%", sdgGoal: 6, targetValue: 18 },
    });
    expect(indicator.statusCode).toBe(201);
    const indicatorId = (indicator.json() as { id: string }).id;
    const value = await test.built.app.inject({
      method: "POST",
      url: `/participation/transparency/indicators/${indicatorId}/values`,
      headers: admin(),
      payload: { periodLabel: "2026-Q1", value: 21.5 },
    });
    expect(value.statusCode).toBe(201);

    const project = await test.built.app.inject({
      method: "POST",
      url: "/participation/transparency/projects",
      headers: admin(),
      payload: {
        title: "Riverside park",
        description: "Renovation",
        budgetCents: 500_000,
        executedCents: 125_000,
        status: "ongoing",
      },
    });
    expect(project.statusCode).toBe(201);

    const alphaView = await test.built.app.inject({
      method: "GET",
      url: "/public/transparency",
      headers: host("alpha.test"),
    });
    expect(alphaView.statusCode).toBe(200);
    const body = alphaView.json() as {
      contracts: { title: string }[];
      indicators: { code: string; values: { value: number }[] }[];
      projects: { title: string }[];
    };
    expect(body.contracts.map((c) => c.title)).toEqual(["Road resurfacing"]);
    expect(body.indicators[0]?.values[0]?.value).toBe(21.5);
    expect(body.projects.map((p) => p.title)).toEqual(["Riverside park"]);

    const betaView = await test.built.app.inject({
      method: "GET",
      url: "/public/transparency",
      headers: host("beta.test"),
    });
    const betaBody = betaView.json() as { contracts: unknown[]; indicators: unknown[]; projects: unknown[] };
    expect(betaBody).toEqual({ contracts: [], indicators: [], projects: [] });

    // Operators cannot manage transparency records.
    const denied = await test.built.app.inject({
      method: "POST",
      url: "/participation/transparency/contracts",
      headers: operator(),
      payload: {
        title: "Nope",
        contractorName: "X",
        procedureType: "direct",
        amountCents: 1,
      },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("moderates consultation comments before they go public", async () => {
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/consultation-comments",
      headers: host("alpha.test"),
      payload: {
        targetType: "document",
        targetId: "doc-1",
        authorName: "Maria",
        body: "Please extend the sidewalk.",
      },
    });
    expect(submitted.statusCode).toBe(201);
    const comment = submitted.json() as { id: string; status: string };
    expect(comment.status).toBe("pending");

    const beforeModeration = await test.built.app.inject({
      method: "GET",
      url: "/public/consultation-comments?targetType=document&targetId=doc-1",
      headers: host("alpha.test"),
    });
    expect((beforeModeration.json() as { items: unknown[] }).items).toEqual([]);

    const moderated = await test.built.app.inject({
      method: "POST",
      url: `/participation/transparency/comments/${comment.id}/moderate`,
      headers: admin(),
      payload: { decision: "published" },
    });
    expect(moderated.statusCode).toBe(200);

    const afterModeration = await test.built.app.inject({
      method: "GET",
      url: "/public/consultation-comments?targetType=document&targetId=doc-1",
      headers: host("alpha.test"),
    });
    expect(
      (afterModeration.json() as { items: { body: string }[] }).items.map((i) => i.body),
    ).toEqual(["Please extend the sidewalk."]);
  });

  it("keeps whistleblowing encrypted and restricted to sensitive staff", async () => {
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/whistleblowing",
      headers: host("alpha.test"),
      payload: {
        category: "procurement",
        body: "Evidence of bid rigging in tender 12.",
        pin: "4821",
      },
    });
    expect(submitted.statusCode).toBe(201);
    const created = submitted.json() as { id: string; code: string; feedbackDueAt: string };
    expect(created.code).toMatch(/^DEN-/);

    const wrongPin = await test.built.app.inject({
      method: "POST",
      url: "/public/whistleblowing/status",
      headers: host("alpha.test"),
      payload: { code: created.code, pin: "0000" },
    });
    expect(wrongPin.statusCode).toBe(404);

    const status = await test.built.app.inject({
      method: "POST",
      url: "/public/whistleblowing/status",
      headers: host("alpha.test"),
      payload: { code: created.code, pin: "4821" },
    });
    expect(status.statusCode).toBe(200);
    expect((status.json() as { status: string }).status).toBe("received");

    // Operator lacks protection:sensitive.
    const denied = await test.built.app.inject({
      method: "GET",
      url: "/participation/transparency/whistleblowing",
      headers: operator(),
    });
    expect(denied.statusCode).toBe(403);

    const queue = await test.built.app.inject({
      method: "GET",
      url: "/participation/transparency/whistleblowing",
      headers: admin(),
    });
    expect(queue.statusCode).toBe(200);
    const items = (queue.json() as { items: { body: string }[] }).items;
    expect(items[0]?.body).toBe("Evidence of bid rigging in tender 12.");

    const transition = await test.built.app.inject({
      method: "POST",
      url: `/participation/transparency/whistleblowing/${created.id}/transition`,
      headers: admin(),
      payload: { status: "under_review" },
    });
    expect(transition.statusCode).toBe(200);
  });

  it("answers LADA requests and records accessibility feedback", async () => {
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/information-requests",
      headers: host("alpha.test"),
      payload: {
        requesterName: "João",
        email: "joao@example.test",
        subject: "Bridge inspection reports",
        body: "Please provide the 2025 inspection reports for the bridge.",
      },
    });
    expect(submitted.statusCode).toBe(201);
    const created = submitted.json() as { id: string; code: string };
    expect(created.code).toMatch(/^LADA-/);

    const answered = await test.built.app.inject({
      method: "POST",
      url: `/participation/transparency/information-requests/${created.id}/respond`,
      headers: admin(),
      payload: { status: "answered", answer: "Reports are attached in the portal." },
    });
    expect(answered.statusCode).toBe(200);

    const status = await test.built.app.inject({
      method: "POST",
      url: "/public/information-requests/status",
      headers: host("alpha.test"),
      payload: { code: created.code, email: "joao@example.test" },
    });
    expect(status.statusCode).toBe(200);
    const statusBody = status.json() as { status: string; answer: string | null };
    expect(statusBody.status).toBe("answered");
    expect(statusBody.answer).toContain("attached");

    const feedback = await test.built.app.inject({
      method: "POST",
      url: "/public/accessibility-feedback",
      headers: host("alpha.test"),
      payload: { pageUrl: "/notices", description: "Table columns lack headers." },
    });
    expect(feedback.statusCode).toBe(201);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/participation/transparency/accessibility-feedback",
      headers: admin(),
    });
    expect(
      (list.json() as { items: { description: string }[] }).items.map((i) => i.description),
    ).toEqual(["Table columns lack headers."]);
  });
});
