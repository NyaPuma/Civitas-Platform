import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createGeospatialTestApp,
  integrationEnabled,
  migrateGeospatialTestDatabase,
  newTenantFixture,
  resetGeospatialTestDatabase,
  tokenFor,
  type GeospatialTestApp,
  type TenantFixture,
} from "../helpers.ts";

const POLYGON = {
  type: "Polygon",
  coordinates: [
    [
      [-8.7, 41.1],
      [-8.6, 41.1],
      [-8.6, 41.2],
      [-8.7, 41.1],
    ],
  ],
};

describe.skipIf(!integrationEnabled)("risk catalogue", () => {
  let test: GeospatialTestApp;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateGeospatialTestDatabase();
    test = await createGeospatialTestApp();
    beta = newTenantFixture();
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

  async function createRisk(
    body: Record<string, unknown> = {
      name: "Riverside flood",
      category: "flood",
      probability: 3,
      severity: 4,
      exposure: 3,
      mitigation: "Embankment reinforcement",
      geometry: POLYGON,
    },
    token = alphaToken,
  ): Promise<{ id: string; version: number; riskLevel: string; status: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/risks",
      headers: auth(token),
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      id: string;
      version: number;
      riskLevel: string;
      status: string;
    };
  }

  it("creates a risk with a computed level and lists it for the owner", async () => {
    const risk = await createRisk();
    expect(risk.riskLevel).toBe("high"); // 3 x 4 x 3 = 36
    expect(risk.status).toBe("draft");
    const own = await test.built.app.inject({
      method: "GET",
      url: "/risks",
      headers: auth(alphaToken),
    });
    const items = (own.json() as { items: Array<{ name: string; geometryType: string }> }).items;
    expect(items.map((item) => item.name)).toEqual(["Riverside flood"]);
    expect(items[0]?.geometryType).toBe("POLYGON");
    const other = await test.built.app.inject({
      method: "GET",
      url: "/risks",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("rejects cross-tenant updates", async () => {
    const risk = await createRisk();
    const response = await test.built.app.inject({
      method: "PATCH",
      url: `/risks/${risk.id}`,
      headers: auth(betaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(response.statusCode).toBe(404);
  });

  it("rejects invalid geometry coordinates", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/risks",
      headers: auth(alphaToken),
      payload: {
        name: "Impossible risk",
        category: "other",
        probability: 1,
        severity: 1,
        exposure: 1,
        geometry: { type: "Point", coordinates: [999, 999] },
      },
    });
    expect(response.statusCode).toBe(400);
  });

  it("publishes a risk to the public projection only", async () => {
    const risk = await createRisk();
    const before = await test.built.app.inject({
      method: "GET",
      url: "/public/risks",
      headers: { host: "alpha.test" },
    });
    expect((before.json() as { items: unknown[] }).items).toHaveLength(0);

    const published = await test.built.app.inject({
      method: "PATCH",
      url: `/risks/${risk.id}`,
      headers: auth(alphaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(published.statusCode).toBe(200);

    const after = await test.built.app.inject({
      method: "GET",
      url: "/public/risks",
      headers: { host: "alpha.test" },
    });
    expect(after.statusCode).toBe(200);
    const body = after.json() as {
      tenantName: string;
      items: Array<{ name: string; riskLevel: string; geometryType: string; geometry: unknown }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      name: "Riverside flood",
      riskLevel: "high",
      geometryType: "POLYGON",
    });
    expect(body.items[0]?.geometry).toBeTruthy();

    const archived = await test.built.app.inject({
      method: "PATCH",
      url: `/risks/${risk.id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: 2 },
    });
    expect(archived.statusCode).toBe(200);
    const hidden = await test.built.app.inject({
      method: "GET",
      url: "/public/risks",
      headers: { host: "alpha.test" },
    });
    expect((hidden.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(test.keys, test.alpha, ["risks:read"], "viewer");
    const response = await test.built.app.inject({
      method: "POST",
      url: "/risks",
      headers: auth(viewerToken),
      payload: {
        name: "Viewer risk",
        category: "other",
        probability: 1,
        severity: 1,
        exposure: 1,
        geometry: POLYGON,
      },
    });
    expect(response.statusCode).toBe(403);
  });
});
