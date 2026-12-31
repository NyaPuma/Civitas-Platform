import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

describe.skipIf(!integrationEnabled)("mobility & environment registers", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    alpha = newTenantFixture();
    beta = newTenantFixture();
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
    alphaToken = await tokenFor(test.keys, alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("detects same-street overlapping public works", async () => {
    const first = await test.built.app.inject({
      method: "POST",
      url: "/mobility/public-works",
      headers: auth(alphaToken),
      payload: {
        title: "Water main renewal",
        streetLabel: "Main Street",
        utility: "water",
        startsOn: "2026-03-01",
        endsOn: "2026-03-20",
      },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ overlaps: [] });

    const second = await test.built.app.inject({
      method: "POST",
      url: "/mobility/public-works",
      headers: auth(alphaToken),
      payload: {
        title: "Fiber ducting",
        streetLabel: "main street",
        utility: "telecom",
        startsOn: "2026-03-10",
        endsOn: "2026-03-25",
      },
    });
    expect(second.statusCode).toBe(201);
    const overlaps = (second.json() as { overlaps: Array<Record<string, unknown>> }).overlaps;
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]).toMatchObject({ title: "Water main renewal" });

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: "/public/public-works",
      headers: { host: "beta.test" },
    });
    expect((otherTenant.json() as { items: unknown[] }).items).toHaveLength(0);

    const ownPublic = await test.built.app.inject({
      method: "GET",
      url: "/public/public-works",
      headers: { host: "alpha.test" },
    });
    expect((ownPublic.json() as { items: unknown[] }).items).toHaveLength(2);
  });

  it("issues space licences verifiable publicly without the holder name", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/mobility/space-licences",
      headers: auth(alphaToken),
      payload: {
        holderName: "Café Central Lda",
        kind: "terrace",
        locationLabel: "Main square",
        validFrom: "2026-01-01",
        validTo: "2026-12-31",
      },
    });
    expect(created.statusCode).toBe(201);
    const licence = created.json() as { code: string };
    expect(licence.code).toMatch(/^LIC-[0-9A-F]{8}$/);

    const verified = await test.built.app.inject({
      method: "GET",
      url: `/public/space-licences/${licence.code}`,
      headers: { host: "alpha.test" },
    });
    expect(verified.statusCode).toBe(200);
    const body = verified.json() as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "terrace", status: "active" });
    expect(body).not.toHaveProperty("holderName");

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: `/public/space-licences/${licence.code}`,
      headers: { host: "beta.test" },
    });
    expect(otherTenant.statusCode).toBe(404);
  });

  it("registers parking permits, school routes and lighting assets per tenant", async () => {
    const permit = await test.built.app.inject({
      method: "POST",
      url: "/mobility/parking-permits",
      headers: auth(alphaToken),
      payload: {
        holderName: "Maria Resident",
        plate: "12-ab-34",
        zoneLabel: "Historic centre",
        validFrom: "2026-01-01",
        validTo: "2026-12-31",
      },
    });
    expect(permit.statusCode).toBe(201);
    expect(permit.json()).toMatchObject({ plate: "12-AB-34" });

    const route = await test.built.app.inject({
      method: "POST",
      url: "/mobility/school-routes",
      headers: auth(alphaToken),
      payload: { label: "Route A — north villages", stopsNote: "Aldeia, Igreja, Escola", accessible: true },
    });
    expect(route.statusCode).toBe(201);

    const publicRoutes = await test.built.app.inject({
      method: "GET",
      url: "/public/school-routes",
      headers: { host: "alpha.test" },
    });
    expect((publicRoutes.json() as { items: unknown[] }).items).toHaveLength(1);

    const lighting = await test.built.app.inject({
      method: "POST",
      url: "/mobility/lighting",
      headers: auth(alphaToken),
      payload: { kind: "luminaire", label: "Lamp post 12", parish: "Centro", geometry: { lon: -8.62, lat: 41.16 }, status: "faulty" },
    });
    expect(lighting.statusCode).toBe(201);
    expect(lighting.json()).toMatchObject({ status: "faulty" });

    const betaList = await test.built.app.inject({
      method: "GET",
      url: "/mobility/parking-permits",
      headers: auth(betaToken),
    });
    expect((betaList.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("publishes the waste calendar and accepts bulky pickup requests with a tracking code", async () => {
    const schedule = await test.built.app.inject({
      method: "POST",
      url: "/environment/waste-schedules",
      headers: auth(alphaToken),
      payload: { zoneLabel: "Centro", wasteType: "recycling", weekdays: [1, 4], notes: "Containers by the church" },
    });
    expect(schedule.statusCode).toBe(201);

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/waste-schedules",
      headers: { host: "alpha.test" },
    });
    const items = (pub.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ wasteType: "recycling", weekdays: [1, 4] });

    const pickup = await test.built.app.inject({
      method: "POST",
      url: "/public/bulky-pickups",
      headers: { host: "alpha.test" },
      payload: {
        contactName: "João Silva",
        contact: "910000000",
        addressLabel: "Rua das Flores 12",
        itemsNote: "Old sofa and mattress",
        preferredWindow: "Saturday morning",
      },
    });
    expect(pickup.statusCode).toBe(201);
    const pickupBody = pickup.json() as { trackingCode: string; status: string };
    expect(pickupBody.trackingCode).toMatch(/^[0-9A-Z-]{19}$/);
    expect(pickupBody.status).toBe("requested");

    const staffList = await test.built.app.inject({
      method: "GET",
      url: "/environment/bulky-pickups",
      headers: auth(alphaToken),
    });
    const staffItems = (staffList.json() as { items: Array<Record<string, unknown>> }).items;
    expect(staffItems).toHaveLength(1);
    expect(staffItems[0]).toMatchObject({ contactName: "João Silva" });

    const otherTenantList = await test.built.app.inject({
      method: "GET",
      url: "/environment/bulky-pickups",
      headers: auth(betaToken),
    });
    expect((otherTenantList.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("publishes water quality, CRO animals and energy summary", async () => {
    const reading = await test.built.app.inject({
      method: "POST",
      url: "/environment/water-quality",
      headers: auth(alphaToken),
      payload: {
        parameter: "Turbidity",
        value: 0.4,
        unit: "NTU",
        locationLabel: "Central reservoir",
        measuredAt: new Date().toISOString(),
      },
    });
    expect(reading.statusCode).toBe(201);

    const water = await test.built.app.inject({
      method: "GET",
      url: "/public/water-quality",
      headers: { host: "alpha.test" },
    });
    expect((water.json() as { items: unknown[] }).items).toHaveLength(1);

    const animal = await test.built.app.inject({
      method: "POST",
      url: "/environment/animals",
      headers: auth(alphaToken),
      payload: { species: "dog", name: "Rex", status: "available", sex: "male", sterilized: true, description: "Calm, good with children" },
    });
    expect(animal.statusCode).toBe(201);

    const animals = await test.built.app.inject({
      method: "GET",
      url: "/public/animals",
      headers: { host: "alpha.test" },
    });
    const animalItems = (animals.json() as { items: Array<Record<string, unknown>> }).items;
    expect(animalItems[0]).toMatchObject({ name: "Rex", status: "available" });

    const energy = await test.built.app.inject({
      method: "POST",
      url: "/environment/energy",
      headers: auth(alphaToken),
      payload: { buildingLabel: "Town hall", periodMonth: "2026-11-01", consumptionKwh: 12000, solarKwh: 4000 },
    });
    expect(energy.statusCode).toBe(201);

    const duplicate = await test.built.app.inject({
      method: "POST",
      url: "/environment/energy",
      headers: auth(alphaToken),
      payload: { buildingLabel: "Town hall", periodMonth: "2026-11-01", consumptionKwh: 1, solarKwh: 0 },
    });
    expect(duplicate.statusCode).toBe(409);

    const summary = await test.built.app.inject({
      method: "GET",
      url: "/public/energy-summary",
      headers: { host: "alpha.test" },
    });
    expect(summary.json()).toMatchObject({
      buildings: 1,
      consumptionKwh: 12000,
      solarKwh: 4000,
    });
    expect(Number((summary.json() as { co2AvoidedKg: number }).co2AvoidedKg)).toBeGreaterThan(0);
  });

  it("ingests sensor readings only with the station token and flags thresholds", async () => {
    const sensor = await test.built.app.inject({
      method: "POST",
      url: "/environment/sensors",
      headers: auth(alphaToken),
      payload: { code: "AIR-01", kind: "air_quality", label: "Central air station", thresholdValue: 50, thresholdUnit: "µg/m³" },
    });
    expect(sensor.statusCode).toBe(201);
    const sensorBody = sensor.json() as { accessToken: string };
    expect(sensorBody.accessToken.length).toBeGreaterThanOrEqual(16);

    const badToken = await test.built.app.inject({
      method: "POST",
      url: "/environment/sensors/readings",
      headers: { host: "alpha.test" },
      payload: {
        sensorCode: "AIR-01",
        token: "wrong-token-value-1234",
        value: 62,
        measuredAt: new Date().toISOString(),
      },
    });
    expect(badToken.statusCode).toBe(401);

    const good = await test.built.app.inject({
      method: "POST",
      url: "/environment/sensors/readings",
      headers: { host: "alpha.test" },
      payload: {
        sensorCode: "AIR-01",
        token: sensorBody.accessToken,
        value: 62,
        measuredAt: new Date().toISOString(),
      },
    });
    expect(good.statusCode).toBe(201);

    const summaries = await test.built.app.inject({
      method: "GET",
      url: "/public/sensors",
      headers: { host: "alpha.test" },
    });
    const items = (summaries.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ code: "AIR-01", latestValue: 62, aboveThreshold: true });
    expect(items[0]).not.toHaveProperty("accessToken");
  });

  it("accepts burning requests publicly and lets staff decide", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/public/burning-requests",
      headers: { host: "alpha.test" },
      payload: {
        requesterName: "Farmer António",
        contact: "910111222",
        locationLabel: "Plot 44, oak grove",
        kind: "burn_off",
        requestedOn: "2026-12-31",
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ status: "pending" });

    const staffList = await test.built.app.inject({
      method: "GET",
      url: "/environment/burning",
      headers: auth(alphaToken),
    });
    const items = (staffList.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    const id = String(items[0]?.id);

    const decided = await test.built.app.inject({
      method: "PATCH",
      url: `/environment/burning/${id}`,
      headers: auth(alphaToken),
      payload: { status: "authorized" },
    });
    expect(decided.json()).toMatchObject({ status: "authorized" });
  });
});
