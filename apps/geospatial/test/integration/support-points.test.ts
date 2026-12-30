import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withTenantTransaction } from "@civitas/db";
import { eventEnvelopeSchema } from "@civitas/contracts";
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

describe.skipIf(!integrationEnabled)("support points", () => {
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

  async function createPoint(
    token = alphaToken,
    body: Record<string, unknown> = {
      name: "Riverside shelter",
      kind: "shelter",
      capacity: 120,
      contact: "555-0100",
      lon: -8.6,
      lat: 41.2,
    },
  ): Promise<{ id: string; version: number; active: boolean }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/support-points",
      headers: auth(token),
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number; active: boolean };
  }

  it("creates and lists support points for the owning tenant only", async () => {
    await createPoint();
    const own = await test.built.app.inject({
      method: "GET",
      url: "/support-points",
      headers: auth(alphaToken),
    });
    const items = (own.json() as { items: Array<{ name: string; lon: number }> }).items;
    expect(items.map((item) => item.name)).toEqual(["Riverside shelter"]);
    expect(items[0]?.lon).toBeCloseTo(-8.6);
    const other = await test.built.app.inject({
      method: "GET",
      url: "/support-points",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("updates activation with optimistic concurrency", async () => {
    const point = await createPoint();
    const deactivated = await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(alphaToken),
      payload: { active: false, expectedVersion: 1 },
    });
    expect(deactivated.statusCode).toBe(200);
    expect((deactivated.json() as { active: boolean }).active).toBe(false);
    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(alphaToken),
      payload: { active: true, expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("rejects cross-tenant updates", async () => {
    const point = await createPoint();
    const response = await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(betaToken),
      payload: { active: false, expectedVersion: 1 },
    });
    expect(response.statusCode).toBe(404);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(
      test.keys,
      test.alpha,
      ["support-points:read"],
      "viewer",
    );
    const response = await test.built.app.inject({
      method: "POST",
      url: "/support-points",
      headers: auth(viewerToken),
      payload: { name: "Viewer point", kind: "other", lon: 0, lat: 0 },
    });
    expect(response.statusCode).toBe(403);
  });

  it("public endpoint exposes active points without contacts", async () => {
    await createPoint();
    const hidden = await createPoint(alphaToken, {
      name: "Old shelter",
      kind: "shelter",
      lon: -8.5,
      lat: 41.1,
    });
    await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${hidden.id}`,
      headers: auth(alphaToken),
      payload: { active: false, expectedVersion: 1 },
    });
    const response = await test.built.app.inject({
      method: "GET",
      url: "/public/support-points",
      headers: { host: "alpha.test" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      tenantName: string;
      items: Array<{ name: string }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items.map((item) => item.name)).toEqual(["Riverside shelter"]);
    expect(response.body).not.toContain("555-0100");
    expect(response.body).not.toContain("Old shelter");
  });

  it("emits outbox events for created and updated support points", async () => {
    const point = await createPoint();
    await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(alphaToken),
      payload: { active: false, expectedVersion: 1 },
    });
    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: test.alpha.tenantId, actorId: test.alpha.userId },
      async (client) =>
        (
          await client.query<{ payload: unknown }>(
            "SELECT payload FROM outbox WHERE event_type LIKE 'geospatial.support-point.%' ORDER BY occurred_at",
          )
        ).rows,
    );
    expect(events).toHaveLength(2);
    const envelopes = events.map((event) =>
      eventEnvelopeSchema.parse(event.payload),
    );
    expect(envelopes.map((envelope) => envelope.eventType)).toEqual([
      "geospatial.support-point.created",
      "geospatial.support-point.updated",
    ]);
    expect(
      envelopes.every((envelope) => envelope.tenantId === test.alpha.tenantId),
    ).toBe(true);
  });

  it("public endpoint fails closed for an unknown host", async () => {
    const response = await test.built.app.inject({
      method: "GET",
      url: "/public/support-points",
      headers: { host: "unknown.test" },
    });
    expect(response.statusCode).toBe(404);
  });

  it("paginates list results with limit and offset", async () => {
    // Create 3 support points
    await createPoint(alphaToken, {
      name: "Point 1",
      kind: "shelter",
      lon: -8.6,
      lat: 41.2,
    });
    await createPoint(alphaToken, {
      name: "Point 2",
      kind: "meeting_point",
      lon: -8.7,
      lat: 41.3,
    });
    await createPoint(alphaToken, {
      name: "Point 3",
      kind: "health_facility",
      lon: -8.8,
      lat: 41.4,
    });

    // First page: limit=2, offset=0
    const page1 = await test.built.app.inject({
      method: "GET",
      url: "/support-points?limit=2&offset=0",
      headers: auth(alphaToken),
    });
    expect(page1.statusCode).toBe(200);
    const body1 = page1.json() as {
      items: unknown[];
      pagination: { total: number; limit: number; offset: number; hasMore: boolean };
    };
    expect(body1.items).toHaveLength(2);
    expect(body1.pagination.total).toBe(3);
    expect(body1.pagination.limit).toBe(2);
    expect(body1.pagination.offset).toBe(0);
    expect(body1.pagination.hasMore).toBe(true);

    // Second page: limit=2, offset=2
    const page2 = await test.built.app.inject({
      method: "GET",
      url: "/support-points?limit=2&offset=2",
      headers: auth(alphaToken),
    });
    expect(page2.statusCode).toBe(200);
    const body2 = page2.json() as {
      items: unknown[];
      pagination: { total: number; limit: number; offset: number; hasMore: boolean };
    };
    expect(body2.items).toHaveLength(1);
    expect(body2.pagination.total).toBe(3);
    expect(body2.pagination.limit).toBe(2);
    expect(body2.pagination.offset).toBe(2);
    expect(body2.pagination.hasMore).toBe(false);
  });

  it("tracks shelter occupancy publicly and accepts new point kinds", async () => {
    const point = await createPoint();
    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(alphaToken),
      payload: {
        occupiedCount: 37,
        allowsAnimals: true,
        suppliesNote: "Blankets and water available",
        expectedVersion: point.version,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      occupiedCount: 37,
      allowsAnimals: true,
      suppliesNote: "Blankets and water available",
    });

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/support-points",
      headers: { host: "alpha.test" },
    });
    expect(pub.statusCode).toBe(200);
    const items = (pub.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items[0]).toMatchObject({ occupiedCount: 37, allowsAnimals: true });
    expect(items[0]).not.toHaveProperty("suppliesNote");
    expect(items[0]).not.toHaveProperty("contact");

    // Occupancy beyond capacity is rejected by the database CHECK.
    const overCapacity = await test.built.app.inject({
      method: "PATCH",
      url: `/support-points/${point.id}`,
      headers: auth(alphaToken),
      payload: { occupiedCount: 999, expectedVersion: 2 },
    });
    expect(overCapacity.statusCode).toBeGreaterThanOrEqual(400);
    expect(overCapacity.statusCode).toBeLessThan(600);

    const eco = await createPoint(alphaToken, {
      name: "Central eco-point",
      kind: "eco_point",
      lon: -8.61,
      lat: 41.21,
    });
    expect(eco.id).toBeTruthy();
  });
});
