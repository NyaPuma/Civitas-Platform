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

describe.skipIf(!integrationEnabled)("backoffice (lote 9)", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let adminToken: string;
  let operatorToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
    adminToken = await tokenFor(test.keys, alpha, [...permissionsForRole("tenant_admin")]);
    operatorToken = await tokenFor(
      test.keys,
      alpha,
      [...permissionsForRole("operator")],
      "operator",
    );
  });

  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  const op = () => ({ authorization: `Bearer ${operatorToken}` });
  const today = new Date().toISOString().slice(0, 10);
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

  it("tracks assets, maintenance due dates and inspections", async () => {
    const asset = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/assets",
      headers: auth(),
      payload: { code: "GEN-1", name: "Generator", kind: "equipment", location: "Depot" },
    });
    expect(asset.statusCode).toBe(201);
    const assetId = (asset.json() as { id: string }).id;

    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/assets",
      headers: auth(),
      payload: { code: "GEN-1", name: "Other", kind: "equipment" },
    });
    expect(duplicate.statusCode).toBe(409);

    const plan = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/assets/maintenance-plans",
      headers: auth(),
      payload: { assetId, name: "Annual service", intervalMonths: 12, nextDueOn: inDays(10) },
    });
    expect(plan.statusCode).toBe(201);

    const due = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/assets/maintenance-due",
      headers: auth(),
    });
    const items = (due.json() as { items: { assetCode: string; overdue: boolean }[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]?.assetCode).toBe("GEN-1");
    expect(items[0]?.overdue).toBe(false);

    const inspection = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/assets/inspections",
      headers: auth(),
      payload: { assetId, performedOn: today, result: "ok" },
    });
    expect(inspection.statusCode).toBe(201);
  });

  it("manages fleet fuel, reservations and expiries", async () => {
    const vehicle = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/vehicles",
      headers: auth(),
      payload: {
        plate: "AA-00-AA",
        label: "Van 1",
        insuranceExpiresOn: inDays(15),
        inspectionExpiresOn: inDays(200),
      },
    });
    expect(vehicle.statusCode).toBe(201);
    const vehicleId = (vehicle.json() as { id: string }).id;

    const fuel = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/vehicles/fuel-logs",
      headers: auth(),
      payload: { vehicleId, litres: 40.5, costCents: 6500, odometerKm: 120000 },
    });
    expect(fuel.statusCode).toBe(201);

    const startsAt = new Date(Date.now() + 86400000).toISOString();
    const endsAt = new Date(Date.now() + 90000000).toISOString();
    const reservation = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/vehicles/reservations",
      headers: op(),
      payload: { vehicleId, startsAt, endsAt, purpose: "Delivery" },
    });
    expect(reservation.statusCode).toBe(201);

    const clash = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/vehicles/reservations",
      headers: op(),
      payload: { vehicleId, startsAt, endsAt, purpose: "Overlap" },
    });
    expect(clash.statusCode).toBe(409);

    const expiries = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/vehicles/expiries",
      headers: auth(),
    });
    expect((expiries.json() as { items: { plate: string }[] }).items.map((i) => i.plate)).toEqual([
      "AA-00-AA",
    ]);
  });

  it("seals dispatches with a verifiable hash", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/dispatches",
      headers: auth(),
      payload: { title: "Road closure order", body: "Close Rua X on Sunday." },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;

    const before = await test.built.app.inject({
      method: "GET",
      url: `/backoffice/dispatches/${id}/verify`,
      headers: auth(),
    });
    expect((before.json() as { valid: boolean }).valid).toBe(false);

    const signed = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/dispatches/${id}/sign`,
      headers: auth(),
    });
    expect(signed.statusCode).toBe(200);
    expect((signed.json() as { signatureHash: string }).signatureHash).toMatch(/^[0-9a-f]{64}$/);

    const again = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/dispatches/${id}/sign`,
      headers: auth(),
    });
    expect(again.statusCode).toBe(409);

    const verified = await test.built.app.inject({
      method: "GET",
      url: `/backoffice/dispatches/${id}/verify`,
      headers: auth(),
    });
    expect((verified.json() as { valid: boolean }).valid).toBe(true);
  });

  it("issues treasury invoices with instalment references", async () => {
    const denied = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/invoices",
      headers: op(),
      payload: { description: "Fee", amountCents: 10000, dueOn: today },
    });
    expect(denied.statusCode).toBe(403);

    const invoice = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/invoices",
      headers: auth(),
      payload: {
        description: "Licence fee",
        amountCents: 10000,
        dueOn: inDays(-1),
        instalments: 3,
      },
    });
    expect(invoice.statusCode).toBe(201);
    const body = invoice.json() as {
      code: string;
      instalments: { seq: number; amountCents: number; reference: string }[];
      status: string;
    };
    expect(body.code).toMatch(/^FAT-/);
    expect(body.instalments).toHaveLength(3);
    expect(body.instalments.reduce((s, i) => s + i.amountCents, 0)).toBe(10000);
    expect(body.instalments[0]?.reference).toMatch(/^\d{9}$/);

    const list = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/invoices",
      headers: auth(),
    });
    const items = (list.json() as { items: { status: string }[] }).items;
    expect(items[0]?.status).toBe("overdue"); // first instalment due yesterday, unpaid
  });

  it("alerts on managed contracts expiring soon", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/contracts",
      headers: auth(),
      payload: {
        title: "Cleaning services",
        supplier: "CleanLda",
        amountCents: 1200000,
        startsOn: today,
        endsOn: inDays(20),
        guaranteeCents: 50000,
        managerName: "Ana",
        renewalAlertDays: 90,
      },
    });
    expect(created.statusCode).toBe(201);

    const expiring = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/contracts/expiring",
      headers: auth(),
    });
    expect(
      (expiring.json() as { items: { title: string }[] }).items.map((i) => i.title),
    ).toEqual(["Cleaning services"]);
  });

  it("runs the employee portal: leave, announcements and safety", async () => {
    const leave = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/leave-requests",
      headers: op(),
      payload: { kind: "vacation", startsOn: inDays(30), endsOn: inDays(37) },
    });
    expect(leave.statusCode).toBe(201);
    const leaveId = (leave.json() as { id: string }).id;

    const mine = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/leave-requests/mine",
      headers: op(),
    });
    expect((mine.json() as { items: unknown[] }).items).toHaveLength(1);

    const denied = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/leave-requests/${leaveId}/decide`,
      headers: op(),
      payload: { status: "approved" },
    });
    expect(denied.statusCode).toBe(403);

    const decided = await test.built.app.inject({
      method: "POST",
      url: `/backoffice/leave-requests/${leaveId}/decide`,
      headers: auth(),
      payload: { status: "approved", decisionNote: "Enjoy" },
    });
    expect(decided.statusCode).toBe(200);

    const announcement = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/announcements",
      headers: auth(),
      payload: { title: "Fire drill", body: "Drill on Friday at 10:00.", pinned: true },
    });
    expect(announcement.statusCode).toBe(201);

    const safety = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/safety-reports",
      headers: op(),
      payload: { title: "Wet floor", description: "Entrance hall is slippery.", location: "Hall" },
    });
    expect(safety.statusCode).toBe(201);
  });

  it("rolls up work-order stock costs, stock alerts and BI summary", async () => {
    const order = await test.built.app.inject({
      method: "POST",
      url: "/work-orders",
      headers: auth(),
      payload: { title: "Fix lights", description: "", priority: "normal", costCents: 5000 },
    });
    expect(order.statusCode).toBe(201);
    const workOrderId = (order.json() as { id: string }).id;

    const item = await test.built.app.inject({
      method: "POST",
      url: "/protection/stock/items",
      headers: auth(),
      payload: { name: "Lamp bulb", unit: "unit", quantity: 2, reorderThreshold: 5, unitCostCents: 700 },
    });
    expect(item.statusCode).toBe(201);
    const itemId = (item.json() as { id: string }).id;

    const alerts = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/stock-alerts",
      headers: auth(),
    });
    expect((alerts.json() as { items: { name: string }[] }).items.map((i) => i.name)).toEqual([
      "Lamp bulb",
    ]);

    const movement = await test.built.app.inject({
      method: "POST",
      url: "/protection/stock/movements",
      headers: auth(),
      payload: { itemId, kind: "issue", delta: -2, workOrderId },
    });
    expect(movement.statusCode).toBe(201);
    expect((movement.json() as { workOrderId: string | null }).workOrderId).toBe(workOrderId);

    const costs = await test.built.app.inject({
      method: "GET",
      url: `/backoffice/work-orders/${workOrderId}/costs`,
      headers: auth(),
    });
    const costsBody = costs.json() as { manualCostCents: number; stockCostCents: number; totalCents: number };
    expect(costsBody.manualCostCents).toBe(5000);
    expect(costsBody.stockCostCents).toBe(1400);
    expect(costsBody.totalCents).toBe(6400);

    const summary = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/bi/summary",
      headers: auth(),
    });
    expect(summary.statusCode).toBe(200);
    const summaryBody = summary.json() as { stockAlerts: number; openWorkOrders: number };
    expect(summaryBody.stockAlerts).toBe(1);
    expect(summaryBody.openWorkOrders).toBe(1);

    const csv = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/bi/summary.csv",
      headers: auth(),
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body).toContain("stock_alerts,1");
  });

  it("keeps beta backoffice data isolated", async () => {
    const betaToken = await tokenFor(test.keys, beta, [...permissionsForRole("tenant_admin")]);
    const asset = await test.built.app.inject({
      method: "POST",
      url: "/backoffice/assets",
      headers: auth(),
      payload: { code: "GEN-9", name: "Pump", kind: "equipment" },
    });
    expect(asset.statusCode).toBe(201);

    const betaList = await test.built.app.inject({
      method: "GET",
      url: "/backoffice/assets",
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect((betaList.json() as { items: unknown[] }).items).toEqual([]);
  });
});
