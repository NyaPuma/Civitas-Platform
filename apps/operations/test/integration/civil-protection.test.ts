import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  seedIncident,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";
import { buildCapXml } from "../../src/cap.ts";

describe.skipIf(!integrationEnabled)("civil protection extensions", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;
  let ipmaServer: Server;
  let ipmaBaseUrl = "";

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    ipmaServer = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify([
          {
            idAreaAviso: "LIS",
            idRegiao: 11,
            awarenessTypeName: "Rain",
            awarenessLevelName: "Yellow",
            startTime: "2026-12-30T00:00:00",
            endTime: "2026-12-30T23:00:00",
            text: "Heavy rain expected",
          },
          {
            idAreaAviso: "PTP",
            idRegiao: 16,
            awarenessTypeName: "Wind",
            awarenessLevelName: "Orange",
            startTime: "2026-12-30T00:00:00",
            endTime: "2026-12-30T23:00:00",
            text: "Strong coastal wind",
          },
        ]),
      );
    });
    await new Promise<void>((resolve) => ipmaServer.listen(0, "127.0.0.1", resolve));
    const address = ipmaServer.address();
    if (typeof address === "object" && address) {
      ipmaBaseUrl = `http://127.0.0.1:${address.port}`;
    }
    alpha = newTenantFixture();
    beta = newTenantFixture();
    test = await createOperationsTestApp({
      ipmaBaseUrl,
      resolveTenant: async (host) => {
        if (host === "alpha.test") {
          return { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" };
        }
        if (host === "beta.test") {
          return { tenantId: beta.tenantId, status: "active", slug: "beta", name: "Beta" };
        }
        return null;
      },
    });
    alphaToken = await tokenFor(test.keys, alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
    await new Promise<void>((resolve) => ipmaServer.close(() => resolve()));
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("filters incidents by status/type/severity/search", async () => {
    const alphaIncident = await seedIncident(test.built.pool, alpha, "Riverside flood watch");
    await seedIncident(test.built.pool, beta, "Riverside flood watch");
    void alphaIncident;

    const byQuery = await test.built.app.inject({
      method: "GET",
      url: "/incidents?q=flood",
      headers: auth(alphaToken),
    });
    expect(byQuery.statusCode).toBe(200);
    expect((byQuery.json() as { items: unknown[] }).items).toHaveLength(1);

    const noMatch = await test.built.app.inject({
      method: "GET",
      url: "/incidents?q=earthquake",
      headers: auth(alphaToken),
    });
    expect((noMatch.json() as { items: unknown[] }).items).toHaveLength(0);

    const byStatus = await test.built.app.inject({
      method: "GET",
      url: "/incidents?status=resolved",
      headers: auth(alphaToken),
    });
    expect((byStatus.json() as { items: unknown[] }).items).toHaveLength(0);

    const byType = await test.built.app.inject({
      method: "GET",
      url: "/incidents?type=fire",
      headers: auth(alphaToken),
    });
    expect((byType.json() as { items: unknown[] }).items).toHaveLength(1);
  });

  it("logs decisions, exports CSV and keeps tenants apart", async () => {
    const incidentId = await seedIncident(test.built.pool, alpha, "Bridge inspection");
    const created = await test.built.app.inject({
      method: "POST",
      url: "/protection/log",
      headers: auth(alphaToken),
      payload: {
        incidentId,
        kind: "decision",
        body: 'Close bridge, "risk assessed"',
        mentions: ["ops-lead"],
      },
    });
    expect(created.statusCode).toBe(201);

    const ownList = await test.built.app.inject({
      method: "GET",
      url: `/protection/log?incidentId=${incidentId}`,
      headers: auth(alphaToken),
    });
    expect((ownList.json() as { items: unknown[] }).items).toHaveLength(1);

    const otherList = await test.built.app.inject({
      method: "GET",
      url: "/protection/log",
      headers: auth(betaToken),
    });
    expect((otherList.json() as { items: unknown[] }).items).toHaveLength(0);

    const csv = await test.built.app.inject({
      method: "GET",
      url: "/protection/log/export.csv",
      headers: auth(alphaToken),
    });
    expect(csv.statusCode).toBe(200);
    expect(String(csv.body)).toContain("decision");
    expect(String(csv.body)).toContain('"Close bridge, ""risk assessed"""');
  });

  it("manages emergency plans with checklists and emits CAP XML", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/protection/plans",
      headers: auth(alphaToken),
      payload: { code: "PMEPC-2026", title: "Municipal emergency plan", kind: "flood", body: "Activate on red flood warning." },
    });
    expect(created.statusCode).toBe(201);
    const plan = created.json() as { id: string; version: number };
    expect(plan.version).toBe(1);

    const item = await test.built.app.inject({
      method: "POST",
      url: `/protection/plans/${plan.id}/checklist`,
      headers: auth(alphaToken),
      payload: { roleTitle: "COM commander", task: "Open the operations room", sortOrder: 1 },
    });
    expect(item.statusCode).toBe(201);
    const checklistItem = item.json() as { id: string; done: boolean };
    expect(checklistItem.done).toBe(false);

    const done = await test.built.app.inject({
      method: "PATCH",
      url: `/protection/plans/${plan.id}/checklist/${checklistItem.id}`,
      headers: auth(alphaToken),
      payload: { done: true },
    });
    expect(done.json()).toMatchObject({ done: true });

    const activated = await test.built.app.inject({
      method: "PATCH",
      url: `/protection/plans/${plan.id}`,
      headers: auth(alphaToken),
      payload: { activationLevel: "contingency", expectedVersion: 1 },
    });
    expect(activated.json()).toMatchObject({ activationLevel: "contingency", version: 2 });

    const cap = await test.built.app.inject({
      method: "GET",
      url: `/protection/plans/${plan.id}/cap`,
      headers: auth(alphaToken),
    });
    expect(cap.statusCode).toBe(200);
    expect(String(cap.body)).toContain("urn:oasis:names:tc:emergency:cap:1.2");
    expect(String(cap.body)).toContain("<severity>Severe</severity>");

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: `/protection/plans/${plan.id}`,
      headers: auth(betaToken),
    });
    expect(otherTenant.statusCode).toBe(404);
  });

  it("generates well-formed CAP with escaping", () => {
    const xml = buildCapXml({
      title: "Flood <alert> & rain",
      body: "River rising",
      activationLevel: "emergency",
      tenantName: "Alpha",
    });
    expect(xml).toContain("&lt;alert&gt;");
    expect(xml).toContain("&amp;");
    expect(xml).toContain("<urgency>Immediate</urgency>");
  });

  it("applies stock movements atomically and rejects negative stock", async () => {
    const item = await test.built.app.inject({
      method: "POST",
      url: "/protection/stock/items",
      headers: auth(alphaToken),
      payload: { name: "Water bottles", unit: "pack", quantity: 10, reorderThreshold: 4 },
    });
    expect(item.statusCode).toBe(201);
    const itemBody = item.json() as { id: string; belowReorder: boolean };
    expect(itemBody.belowReorder).toBe(false);

    const issue = await test.built.app.inject({
      method: "POST",
      url: "/protection/stock/movements",
      headers: auth(alphaToken),
      payload: { itemId: itemBody.id, kind: "distribution", delta: -7, reason: "Shelter distribution" },
    });
    expect(issue.statusCode).toBe(201);

    const tooMuch = await test.built.app.inject({
      method: "POST",
      url: "/protection/stock/movements",
      headers: auth(alphaToken),
      payload: { itemId: itemBody.id, kind: "issue", delta: -5 },
    });
    expect(tooMuch.statusCode).toBe(409);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/protection/stock/items",
      headers: auth(alphaToken),
    });
    const items = (list.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items[0]).toMatchObject({ quantity: 3, belowReorder: true });
  });

  it("registers shifts and volunteers, and mobilizes volunteers", async () => {
    const shift = await test.built.app.inject({
      method: "POST",
      url: "/protection/shifts",
      headers: auth(alphaToken),
      payload: {
        displayName: "Night watch",
        roleTitle: "Duty officer",
        startsAt: new Date(Date.now() + 3_600_000).toISOString(),
        endsAt: new Date(Date.now() + 7_200_000).toISOString(),
      },
    });
    expect(shift.statusCode).toBe(201);

    const volunteer = await test.built.app.inject({
      method: "POST",
      url: "/protection/volunteers",
      headers: auth(alphaToken),
      payload: { displayName: "Ana Volunteer", contact: "ana@example.pt", certifications: ["first-aid"] },
    });
    expect(volunteer.statusCode).toBe(201);
    const volunteerBody = volunteer.json() as { id: string; version: number };

    const mobilized = await test.built.app.inject({
      method: "PATCH",
      url: `/protection/volunteers/${volunteerBody.id}`,
      headers: auth(alphaToken),
      payload: { status: "mobilized", expectedVersion: volunteerBody.version },
    });
    expect(mobilized.json()).toMatchObject({ status: "mobilized", version: 2 });
  });

  it("stores vulnerable contacts encrypted and only for protection:sensitive", async () => {
    const sensitive = await tokenFor(test.keys, alpha, ["protection:sensitive"]);
    const plain = await tokenFor(test.keys, alpha, ["incidents:read", "incidents:write"]);

    const denied = await test.built.app.inject({
      method: "GET",
      url: "/protection/vulnerable",
      headers: auth(plain),
    });
    expect(denied.statusCode).toBe(403);

    const created = await test.built.app.inject({
      method: "POST",
      url: "/protection/vulnerable",
      headers: auth(sensitive),
      payload: {
        displayName: "Elderly resident",
        parish: "Centro",
        contact: "+351 910 000 000",
        legalBasis: "Consent given 2026-01-10, volunteer visit plan",
        evacuationPlan: "Ground floor, wheelchair access via rear door",
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ contact: "+351 910 000 000" });

    const listed = await test.built.app.inject({
      method: "GET",
      url: "/protection/vulnerable",
      headers: auth(sensitive),
    });
    const items = (listed.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ displayName: "Elderly resident" });
    // At rest the contact is ciphertext, never plaintext.
    const { withTenantTransaction } = await import("@civitas/db");
    const raw = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) => {
        const result = await client.query<{ contact_enc: string }>(
          "SELECT contact_enc FROM vulnerable_contacts WHERE tenant_id = $1",
          [alpha.tenantId],
        );
        return result.rows[0]?.contact_enc;
      },
    );
    expect(raw).toBeTruthy();
    expect(raw).not.toContain("910 000 000");
  });

  it("publishes road closures publicly per tenant and creates work orders from incidents", async () => {
    const incidentId = await seedIncident(test.built.pool, alpha, " fallen tree".trim());
    const closure = await test.built.app.inject({
      method: "POST",
      url: "/protection/road-closures",
      headers: auth(alphaToken),
      payload: {
        title: "Main street closed",
        streetLabel: "Main street",
        reason: "works",
        detourText: "Use North avenue",
        startsAt: new Date(Date.now() - 3_600_000).toISOString(),
        endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
    expect(closure.statusCode).toBe(201);

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/road-closures",
      headers: { host: "alpha.test" },
    });
    const pubBody = pub.json() as { items: Array<Record<string, unknown>> };
    expect(pubBody.items).toHaveLength(1);
    expect(pubBody.items[0]).toMatchObject({ streetLabel: "Main street", detourText: "Use North avenue" });
    expect(pubBody.items[0]).not.toHaveProperty("version");

    const pubOther = await test.built.app.inject({
      method: "GET",
      url: "/public/road-closures",
      headers: { host: "beta.test" },
    });
    expect((pubOther.json() as { items: unknown[] }).items).toHaveLength(0);

    const workOrder = await test.built.app.inject({
      method: "POST",
      url: "/work-orders",
      headers: auth(alphaToken),
      payload: { title: "Remove fallen tree", incidentId, priority: "high", costCents: 15000 },
    });
    expect(workOrder.statusCode).toBe(201);
    const wo = workOrder.json() as { id: string; version: number; status: string };
    expect(wo.status).toBe("open");

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/work-orders/${wo.id}`,
      headers: auth(alphaToken),
      payload: { status: "in_progress", expectedVersion: wo.version },
    });
    expect(updated.json()).toMatchObject({ status: "in_progress", version: 2 });
  });

  it("builds an after-action timeline and refuses photos when storage is unconfigured", async () => {
    const createdIncident = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: auth(alphaToken),
      payload: { title: "Warehouse fire drill", type: "fire", severity: "high" },
    });
    expect(createdIncident.statusCode).toBe(201);
    const incidentId = (createdIncident.json() as { id: string }).id;

    const aar0 = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${incidentId}/aar`,
      headers: auth(alphaToken),
    });
    expect(aar0.statusCode).toBe(200);
    const aarBody = aar0.json() as { report: unknown; timeline: unknown[] };
    expect(aarBody.report).toBeNull();
    expect(aarBody.timeline.length).toBeGreaterThanOrEqual(1);

    const saved = await test.built.app.inject({
      method: "PUT",
      url: `/incidents/${incidentId}/aar`,
      headers: auth(alphaToken),
      payload: { lessonsLearned: "Radio check early", recommendations: "Add second muster point" },
    });
    expect(saved.statusCode).toBe(200);
    expect((saved.json() as { report: { lessonsLearned: string } }).report.lessonsLearned).toBe("Radio check early");

    const photo = await test.built.app.inject({
      method: "POST",
      url: "/public/reports/AAAA-BBBB-CCCC-DDDD/photos",
      headers: { host: "alpha.test", "content-type": "image/jpeg" },
      payload: Buffer.from("fake-jpeg-bytes"),
    });
    // Storage is disabled in tests unless S3 env is wired: honest 503 (or 404 for unknown code if storage were on).
    expect([404, 503]).toContain(photo.statusCode);
    if (photo.statusCode === 503) {
      expect(String(photo.body)).toContain("not configured");
    }
  });

  it("proxies IPMA warnings filtered by area", async () => {
    const all = await test.built.app.inject({
      method: "GET",
      url: "/public/weather/warnings",
      headers: { host: "alpha.test" },
    });
    expect(all.statusCode).toBe(200);
    expect((all.json() as { items: unknown[] }).items).toHaveLength(2);

    const lis = await test.built.app.inject({
      method: "GET",
      url: "/public/weather/warnings?area=LIS",
      headers: { host: "alpha.test" },
    });
    const items = (lis.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ idAreaAviso: "LIS", awarenessLevelName: "Yellow" });
  });

  it("updates a resource GPS location staff-only", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/resources",
      headers: auth(alphaToken),
      payload: { name: "Engine 1", kind: "vehicle", category: "fire", quantity: 1 },
    });
    expect(created.statusCode).toBe(201);
    const resource = created.json() as { id: string };
    expect(resource.id).toBeTruthy();

    const located = await test.built.app.inject({
      method: "POST",
      url: `/resources/${resource.id}/location`,
      headers: auth(alphaToken),
      payload: { lon: -8.62, lat: 41.16 },
    });
    expect(located.statusCode).toBe(200);
    const locatedBody = located.json() as {
      geometry: { lon: number; lat: number } | null;
      locationUpdatedAt: string | null;
    };
    expect(locatedBody.geometry?.lon).toBeCloseTo(-8.62, 3);
    expect(locatedBody.locationUpdatedAt).toBeTruthy();
  });
});
