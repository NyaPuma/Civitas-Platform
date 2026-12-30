import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  resetGeospatialTestDatabase,
  newTenantFixture,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("toponymy, parcels, coverage", () => {
  let test: GeospatialTestApp;
  let alphaToken: string;
  let betaToken: string;
  let beta: TenantFixture;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    beta = newTenantFixture();
    const alphaHolder: { tenantId: string | null } = { tenantId: null };
    test = await createGeospatialTestApp({
      resolveTenant: async (host) => {
        if (host === "alpha.test" && alphaHolder.tenantId) {
          return {
            tenantId: alphaHolder.tenantId,
            status: "active",
            slug: "alpha",
            name: "Alpha",
          };
        }
        if (host === "beta.test") {
          return {
            tenantId: beta.tenantId,
            status: "active",
            slug: "beta",
            name: "Beta",
          };
        }
        return null;
      },
    });
    alphaHolder.tenantId = test.alpha.tenantId;
    alphaToken = await tokenFor(test.keys, test.alpha);
    betaToken = await tokenFor(test.keys, beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetGeospatialTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("registers toponyms with naming history and publishes them per tenant", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/toponyms",
      headers: auth(alphaToken),
      payload: {
        streetName: "Rua das Flores",
        parish: "Centro",
        postalCode: "4050-262",
        previousNames: ["Rua do Rosário"],
        notes: "Renamed in 1987",
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as { id: string; version: number };
    expect(body.version).toBe(1);

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/toponyms/${body.id}`,
      headers: auth(alphaToken),
      payload: {
        streetName: "Rua das Flores",
        parish: "Centro",
        previousNames: ["Rua do Rosário", "Travessa Velha"],
        expectedVersion: 1,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      previousNames: ["Rua do Rosário", "Travessa Velha"],
      version: 2,
    });

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/toponyms?q=flores",
      headers: { host: "alpha.test" },
    });
    expect(pub.statusCode).toBe(200);
    const items = (pub.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ streetName: "Rua das Flores" });
    expect(items[0]).not.toHaveProperty("notes");

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: "/public/toponyms?q=flores",
      headers: { host: "beta.test" },
    });
    expect((otherTenant.json() as { items: unknown[] }).items).toHaveLength(0);

    const badPostal = await test.built.app.inject({
      method: "POST",
      url: "/toponyms",
      headers: auth(alphaToken),
      payload: { streetName: "Rua Errada", parish: "Centro", postalCode: "4050262" },
    });
    expect(badPostal.statusCode).toBe(400);
  });

  it("registers land parcels with computed area and rejects invalid polygons", async () => {
    const square = [
      [-8.63, 41.15],
      [-8.62, 41.15],
      [-8.62, 41.16],
      [-8.63, 41.16],
      [-8.63, 41.15],
    ];
    const created = await test.built.app.inject({
      method: "POST",
      url: "/land-parcels",
      headers: auth(alphaToken),
      payload: {
        label: "Municipal depot lot",
        parish: "Centro",
        ownerType: "municipal",
        encumbrances: "Utility easement on the north edge",
        conservationStatus: "good",
        geometry: { type: "Polygon", coordinates: [square] },
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as {
      id: string;
      areaSquareMetres: number;
      version: number;
    };
    expect(body.areaSquareMetres).toBeGreaterThan(500_000);
    expect(body.areaSquareMetres).toBeLessThan(1_500_000);

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: "/land-parcels",
      headers: auth(betaToken),
    });
    expect((otherTenant.json() as { items: unknown[] }).items).toHaveLength(0);

    const invalid = await test.built.app.inject({
      method: "POST",
      url: "/land-parcels",
      headers: auth(alphaToken),
      payload: {
        label: "Broken lot",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-8.6, 41.1],
              [-8.6, 41.2],
            ],
          ],
        },
      },
    });
    expect(invalid.statusCode).toBe(400);

    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/land-parcels/${body.id}`,
      headers: auth(alphaToken),
      payload: {
        conservationStatus: "needs_attention",
        encumbrances: null,
        expectedVersion: body.version,
      },
    });
    expect(updated.json()).toMatchObject({
      conservationStatus: "needs_attention",
      encumbrances: null,
      version: 2,
    });
  });

  it("returns geodesic coverage distances to the nearest civic points", async () => {
    const school = await test.built.app.inject({
      method: "POST",
      url: "/support-points",
      headers: auth(alphaToken),
      payload: {
        name: "Central school",
        kind: "school",
        lon: -8.62,
        lat: 41.16,
      },
    });
    expect(school.statusCode).toBe(201);
    const pharmacy = await test.built.app.inject({
      method: "POST",
      url: "/support-points",
      headers: auth(alphaToken),
      payload: {
        name: "Pharmacy Central",
        kind: "pharmacy",
        lon: -8.65,
        lat: 41.18,
      },
    });
    expect(pharmacy.statusCode).toBe(201);

    const coverage = await test.built.app.inject({
      method: "GET",
      url: "/public/coverage?lon=-8.62&lat=41.16",
      headers: { host: "alpha.test" },
    });
    expect(coverage.statusCode).toBe(200);
    const body = coverage.json() as {
      nearestByKind: Array<Record<string, unknown>>;
    };
    const kinds = body.nearestByKind.map((item) => item.kind);
    expect(kinds).toContain("school");
    const schoolHit = body.nearestByKind.find((item) => item.kind === "school");
    expect(schoolHit).toMatchObject({ name: "Central school" });
    expect(schoolHit?.distanceMetres).toBeLessThan(50);
    const pharmacyHit = body.nearestByKind.find(
      (item) => item.kind === "pharmacy",
    );
    expect(pharmacyHit).toBeTruthy();
    expect(Number(pharmacyHit?.distanceMetres)).toBeGreaterThan(1000);

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: "/public/coverage?lon=-8.62&lat=41.16",
      headers: { host: "beta.test" },
    });
    expect((otherTenant.json() as { nearestByKind: unknown[] }).nearestByKind).toEqual(
      [],
    );
  });
});
