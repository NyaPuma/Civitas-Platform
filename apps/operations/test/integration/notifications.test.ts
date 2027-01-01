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

describe.skipIf(!integrationEnabled)("notifications and webhooks", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let adminToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({
      resolveTenant: async (host) =>
        host === "alpha.test"
          ? { tenantId: alpha.tenantId, status: "active", slug: "alpha", name: "Alpha" }
          : null,
    });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [...permissionsForRole("tenant_admin")]);
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });

  it("renders templates and enqueues deliveries with an outbox event", async () => {
    const template = await test.built.app.inject({
      method: "POST",
      url: "/notifications/templates",
      headers: auth(),
      payload: {
        key: "service_request.message",
        channel: "email",
        locale: "pt-PT",
        subject: "Request {{code}}",
        body: "Hello {{name}}, about {{code}}: {{message}}",
      },
    });
    expect(template.statusCode).toBe(201);

    const enqueued = await test.built.app.inject({
      method: "POST",
      url: "/notifications/deliveries",
      headers: auth(),
      payload: {
        channel: "email",
        recipient: "maria@example.test",
        templateKey: "service_request.message",
        payload: { code: "REQ-1", name: "Maria", message: "Please send the plan." },
      },
    });
    expect(enqueued.statusCode).toBe(201);
    const delivery = enqueued.json() as { id: string; subject: string; status: string };
    expect(delivery.subject).toBe("Request REQ-1");
    expect(delivery.status).toBe("queued");

    const list = await test.built.app.inject({
      method: "GET",
      url: "/notifications/deliveries",
      headers: auth(),
    });
    expect((list.json() as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([
      delivery.id,
    ]);

    // Signed gateway callback settles the delivery; forged callbacks fail.
    const forged = await test.built.app.inject({
      method: "POST",
      url: "/notifications/callback",
      headers: { "x-notification-signature": "deadbeef" },
      payload: { tenantId: alpha.tenantId, deliveryId: delivery.id, status: "sent" },
    });
    expect(forged.statusCode).toBe(400);

    const signature = createHmac("sha256", "test-notification-secret")
      .update(`${alpha.tenantId}.${delivery.id}.sent`)
      .digest("hex");
    const settled = await test.built.app.inject({
      method: "POST",
      url: "/notifications/callback",
      headers: { "x-notification-signature": signature },
      payload: {
        tenantId: alpha.tenantId,
        deliveryId: delivery.id,
        status: "sent",
        reference: "gw-1",
      },
    });
    expect(settled.statusCode).toBe(200);
    expect((settled.json() as { status: string }).status).toBe("sent");
  });

  it("notifies citizens when staff answer a service request", async () => {
    const form = await test.built.app.inject({
      method: "POST",
      url: "/servico/forms",
      headers: auth(),
      payload: {
        serviceKey: "licence",
        title: "Licence",
        fields: [{ key: "notes", label: "Notes", type: "text", required: true }],
      },
    });
    expect(form.statusCode).toBe(201);

    const submitted = await test.built.app.inject({
      method: "POST",
      url: "/public/servico/requests",
      headers: { host: "alpha.test" },
      payload: {
        serviceKey: "licence",
        citizenName: "Maria",
        citizenEmail: "maria@example.test",
        subject: "Licence request",
        answers: { notes: "Please hurry" },
      },
    });
    expect(submitted.statusCode).toBe(201);
    const requestId = (submitted.json() as { id: string }).id;

    const transition = await test.built.app.inject({
      method: "POST",
      url: `/servico/requests/${requestId}/transition`,
      headers: auth(),
      payload: { status: "missing_info", message: "Send the ID copy." },
    });
    expect(transition.statusCode).toBe(200);

    const deliveries = await test.built.app.inject({
      method: "GET",
      url: "/notifications/deliveries",
      headers: auth(),
    });
    const items = (deliveries.json() as { items: { templateKey: string; recipient: string }[] })
      .items;
    expect(items).toHaveLength(1);
    expect(items[0]?.templateKey).toBe("service_request.message");
    expect(items[0]?.recipient).toBe("maria@example.test");
  });

  it("queues webhook deliveries for paid payment references", async () => {
    const endpoint = await test.built.app.inject({
      method: "POST",
      url: "/webhooks/endpoints",
      headers: auth(),
      payload: {
        url: "https://hooks.test/payments",
        events: ["payment.paid"],
        description: "Treasury ERP",
      },
    });
    expect(endpoint.statusCode).toBe(201);
    const created = endpoint.json() as { id: string; secret: string };
    expect(created.secret.length).toBeGreaterThanOrEqual(32);

    const listed = await test.built.app.inject({
      method: "GET",
      url: "/webhooks/endpoints",
      headers: auth(),
    });
    const listedBody = listed.json() as { items: { secret?: string }[] };
    expect(listedBody.items[0]?.secret).toBeUndefined();

    const payment = await test.built.app.inject({
      method: "POST",
      url: "/servico/payments",
      headers: auth(),
      payload: { description: "Fee", amountCents: 2500 },
    });
    expect(payment.statusCode).toBe(201);
    const reference = (payment.json() as { reference: string }).reference;

    const signature = createHmac("sha256", "test-payments-secret")
      .update(`${alpha.tenantId}.12345.${reference}.paid`)
      .digest("hex");
    const settled = await test.built.app.inject({
      method: "POST",
      url: "/servico/payments/callback",
      headers: { "x-payment-signature": signature },
      payload: {
        tenantId: alpha.tenantId,
        entity: "12345",
        reference,
        status: "paid",
      },
    });
    expect(settled.statusCode).toBe(200);

    const deliveries = await test.built.app.inject({
      method: "GET",
      url: "/webhooks/deliveries",
      headers: auth(),
    });
    const items = (deliveries.json() as { items: { eventType: string; status: string }[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]?.eventType).toBe("payment.paid");
    expect(items[0]?.status).toBe("queued");
  });
});
