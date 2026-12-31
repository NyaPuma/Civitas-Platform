import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { permissionsForRole } from "@civitas/contracts";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  resetOperationsTestDatabase,
  tokenFor,
  type OperationsTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("balcao unico (servico)", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let adminToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({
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
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [...permissionsForRole("tenant_admin")]);
    betaToken = await tokenFor(test.keys, beta, [...permissionsForRole("tenant_admin")]);
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  const host = (h: string) => ({ host: h });

  async function createLicenceForm(token = adminToken): Promise<void> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/servico/forms",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        serviceKey: "terrace-licence",
        title: "Terrace licence",
        slaDays: 20,
        fields: [
          { key: "address", label: "Address", type: "text", required: true },
          { key: "seats", label: "Seats", type: "number", required: true },
          { key: "zone", label: "Zone", type: "select", required: false, options: ["old-town", "riverside"] },
        ],
      },
    });
    expect(response.statusCode).toBe(201);
  }

  it("submits a versioned form request and threads staff messages", async () => {
    await createLicenceForm();

    const forms = await test.built.app.inject({
      method: "GET",
      url: "/public/servico/forms",
      headers: host("alpha.test"),
    });
    expect(forms.statusCode).toBe(200);
    expect((forms.json() as { items: { serviceKey: string }[] }).items[0]?.serviceKey).toBe(
      "terrace-licence",
    );

    const invalid = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests",
      headers: host("alpha.test"),
      payload: {
        serviceKey: "terrace-licence",
        citizenName: "Maria",
        citizenEmail: "maria@example.test",
        subject: "Terrace at Rua X",
        answers: { address: "Rua X 1" },
      },
    });
    expect(invalid.statusCode).toBe(400);

    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests",
      headers: host("alpha.test"),
      payload: {
        serviceKey: "terrace-licence",
        citizenName: "Maria",
        citizenEmail: "maria@example.test",
        subject: "Terrace at Rua X",
        answers: { address: "Rua X 1", seats: 8, zone: "old-town" },
        representation: {
          representativeName: "Maria",
          representedName: "Café Central Lda",
          relationship: "manager",
          declarationAccepted: true,
        },
      },
    });
    expect(submitted.statusCode).toBe(201);
    const created = submitted.json() as { id: string; code: string };
    expect(created.code).toMatch(/^REQ-/);

    const staffAsk = await test.built.app.inject({
      method: "POST",
      url: `/servico/requests/${created.id}/transition`,
      headers: auth(),
      payload: {
        status: "missing_info",
        message: "Please attach the front elevation plan.",
        deadlineDays: 10,
      },
    });
    expect(staffAsk.statusCode).toBe(200);

    const citizenReply = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests/messages",
      headers: host("alpha.test"),
      payload: {
        code: created.code,
        email: "maria@example.test",
        body: "Plan attached to the shared folder.",
      },
    });
    expect(citizenReply.statusCode).toBe(201);

    const status = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests/status",
      headers: host("alpha.test"),
      payload: { code: created.code, email: "maria@example.test" },
    });
    expect(status.statusCode).toBe(200);
    const body = status.json() as {
      status: string;
      messages: { authorKind: string; body: string }[];
    };
    expect(body.status).toBe("missing_info");
    expect(body.messages.map((m) => m.authorKind)).toEqual(["staff", "citizen"]);

    // Tenant isolation: beta cannot read alpha's request.
    const foreign = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests/status",
      headers: host("beta.test"),
      payload: { code: created.code, email: "maria@example.test" },
    });
    expect(foreign.statusCode).toBe(404);
  });

  it("keeps drafts invisible until submitted with the token", async () => {
    await createLicenceForm();
    const draft = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests/drafts",
      headers: host("alpha.test"),
      payload: {
        serviceKey: "terrace-licence",
        citizenName: "João",
        citizenEmail: "joao@example.test",
        subject: "Draft terrace",
        answers: { address: "Rua Y 2" },
      },
    });
    expect(draft.statusCode).toBe(201);
    const created = draft.json() as { code: string; draftToken: string };

    const wrongToken = await test.built.app.inject({
      method: "POST",
      url: `/public/servico/requests/drafts/${created.code}/submit`,
      headers: { ...host("alpha.test"), "x-draft-token": "nope-nope-nope" },
    });
    expect(wrongToken.statusCode).toBe(404);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/servico/requests",
      headers: auth(),
    });
    expect((list.json() as { items: unknown[] }).items).toEqual([]);

    const submitted = await test.built.app.inject({
      method: "POST",
      url: `/public/servico/requests/drafts/${created.code}/submit`,
      headers: { ...host("alpha.test"), "x-draft-token": created.draftToken },
    });
    expect(submitted.statusCode).toBe(400); // required seats answer still missing
  });

  it("books appointments on slot boundaries without double booking", async () => {
    const service = await test.built.app.inject({
      method: "POST",
      url: "/servico/appointment-services",
      headers: auth(),
      payload: { name: "General desk", location: "Town hall", slotMinutes: 30 },
    });
    expect(service.statusCode).toBe(201);
    const serviceId = (service.json() as { id: string }).id;

    const startsAt = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    startsAt.setUTCSeconds(0, 0);
    startsAt.setUTCMinutes(startsAt.getUTCMinutes() < 30 ? 30 : 0);

    const booked = await test.built.app.inject({
      method: "POST",
      url: "/public/appointments",
      headers: host("alpha.test"),
      payload: {
        serviceId,
        citizenName: "Ana",
        citizenEmail: "ana@example.test",
        startsAt: startsAt.toISOString(),
      },
    });
    expect(booked.statusCode).toBe(201);
    const booking = booked.json() as { id: string; code: string };
    expect(booking.code).toMatch(/^MRK-/);

    const clash = await test.built.app.inject({
      method: "POST",
      url: "/public/appointments",
      headers: host("alpha.test"),
      payload: {
        serviceId,
        citizenName: "Rui",
        citizenEmail: "rui@example.test",
        startsAt: startsAt.toISOString(),
      },
    });
    expect(clash.statusCode).toBe(409);

    const misaligned = await test.built.app.inject({
      method: "POST",
      url: "/public/appointments",
      headers: host("alpha.test"),
      payload: {
        serviceId,
        citizenName: "Rui",
        citizenEmail: "rui@example.test",
        startsAt: new Date(startsAt.getTime() + 15 * 60 * 1000).toISOString(),
      },
    });
    expect(misaligned.statusCode).toBe(400);

    const checkin = await test.built.app.inject({
      method: "POST",
      url: `/servico/bookings/${booking.id}/transition`,
      headers: auth(),
      payload: { status: "checked_in" },
    });
    expect(checkin.statusCode).toBe(200);
  });

  it("issues MB-style references and settles them only via signed callback", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/servico/payments",
      headers: auth(),
      payload: {
        description: "Terrace fee",
        amountCents: 1500,
        citizenEmail: "maria@example.test",
      },
    });
    expect(created.statusCode).toBe(201);
    const payment = created.json() as { entity: string; reference: string; status: string };
    expect(payment.entity).toBe("12345");
    expect(payment.reference).toMatch(/^\d{9}$/);

    const status = await test.built.app.inject({
      method: "POST",
      url: "/public/payments/status",
      headers: host("alpha.test"),
      payload: { reference: payment.reference },
    });
    expect((status.json() as { status: string }).status).toBe("pending");

    const forged = await test.built.app.inject({
      method: "POST",
      url: "/servico/payments/callback",
      headers: { "x-payment-signature": "deadbeef" },
      payload: {
        tenantId: alpha.tenantId,
        entity: payment.entity,
        reference: payment.reference,
        status: "paid",
      },
    });
    expect(forged.statusCode).toBe(400);

    const signature = createHmac("sha256", "test-payments-secret")
      .update(`${alpha.tenantId}.${payment.entity}.${payment.reference}.paid`)
      .digest("hex");
    const settled = await test.built.app.inject({
      method: "POST",
      url: "/servico/payments/callback",
      headers: { "x-payment-signature": signature },
      payload: {
        tenantId: alpha.tenantId,
        entity: payment.entity,
        reference: payment.reference,
        status: "paid",
      },
    });
    expect(settled.statusCode).toBe(200);
    expect((settled.json() as { status: string }).status).toBe("paid");
  });

  it("triages complaints with metrics and records csat", async () => {
    await createLicenceForm();
    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests",
      headers: host("alpha.test"),
      payload: {
        serviceKey: "terrace-licence",
        citizenName: "Maria",
        citizenEmail: "maria@example.test",
        subject: "Terrace",
        answers: { address: "Rua X 1", seats: 4 },
      },
    });
    const requestCode = (submitted.json() as { code: string }).code;

    const complaint = await test.built.app.inject({
      method: "POST",
      url: "/public/complaints",
      headers: host("alpha.test"),
      payload: {
        kind: "complaint",
        subject: "Slow response",
        body: "My request waited three weeks.",
        organizationalUnit: "Urbanismo",
        citizenEmail: "maria@example.test",
      },
    });
    expect(complaint.statusCode).toBe(201);
    const createdComplaint = complaint.json() as { id: string; code: string };
    expect(createdComplaint.code).toMatch(/^REC-/);

    const metrics = await test.built.app.inject({
      method: "GET",
      url: "/servico/complaints/metrics",
      headers: auth(),
    });
    const metricsBody = metrics.json() as { total: number; byUnit: Record<string, number> };
    expect(metricsBody.total).toBe(1);
    expect(metricsBody.byUnit["Urbanismo"]).toBe(1);

    const csat = await test.built.app.inject({
      method: "POST",
      url: "/public/csat",
      headers: host("alpha.test"),
      payload: { subjectType: "service_request", subjectCode: requestCode, score: 4 },
    });
    expect(csat.statusCode).toBe(201);

    const csatMetrics = await test.built.app.inject({
      method: "GET",
      url: "/servico/csat-metrics",
      headers: auth(),
    });
    expect((csatMetrics.json() as { total: number }).total).toBe(1);
  });

  it("serves Open311 v2 discovery, services and requests", async () => {
    const discovery = await test.built.app.inject({
      method: "GET",
      url: "/.well-known/open311/v2/discovery",
      headers: host("alpha.test"),
    });
    expect(discovery.statusCode).toBe(200);
    expect((discovery.json() as { version: string }).version).toBe("2.0");

    const created = await test.built.app.inject({
      method: "POST",
      url: "/public/open311/requests.json",
      headers: host("alpha.test"),
      payload: {
        service_code: "pothole",
        description: "Pothole via Open311",
        lat: 39.5,
        long: -8.8,
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as { service_request_id: string };
    expect(body.service_request_id).toBeTruthy();

    const fetched = await test.built.app.inject({
      method: "GET",
      url: `/public/open311/requests/${body.service_request_id}.json`,
      headers: host("alpha.test"),
    });
    expect(fetched.statusCode).toBe(200);
    expect((fetched.json() as { request: { status: string } }).request.status).toBe("open");
  });

  it("keeps beta forms and tokens isolated from alpha", async () => {
    await createLicenceForm();
    const betaForms = await test.built.app.inject({
      method: "GET",
      url: "/public/servico/forms",
      headers: host("beta.test"),
    });
    expect((betaForms.json() as { items: unknown[] }).items).toEqual([]);

    const betaList = await test.built.app.inject({
      method: "GET",
      url: "/servico/forms",
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect((betaList.json() as { items: unknown[] }).items).toEqual([]);
  });
});
