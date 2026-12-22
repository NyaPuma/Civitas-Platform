import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eventEnvelopeSchema } from "@civitas/contracts";
import { withTenantTransaction } from "@civitas/db";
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

describe.skipIf(!integrationEnabled)("operations incidents", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;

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
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetOperationsTestDatabase();
  });

  function createIncident(token: string, title: string) {
    return test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: { authorization: `Bearer ${token}` },
      payload: { title, type: "fire", severity: "medium" },
    });
  }

  function publicPins(host: string) {
    return test.built.app.inject({
      method: "GET",
      url: "/public-incidents",
      headers: { host },
    });
  }

  function listedReferences(response: Awaited<ReturnType<typeof publicPins>>) {
    const body = response.json() as { items: Array<{ reference: string }> };
    return body.items.map((item) => item.reference);
  }

  async function seedPublicReport(tenant: TenantFixture): Promise<string> {
    return withTenantTransaction(
      test.built.pool,
      { tenantId: tenant.tenantId, actorId: tenant.userId },
      async (client) => {
        const result = await client.query<{ id: string }>(
          `INSERT INTO incidents
             (tenant_id, title, description, location, type, severity,
              source, report_category, geometry, created_by)
           VALUES ($1, $2, 'Pothole near the bridge', 'Bridge street',
                   'other', 'low', 'public_report', 'pothole',
                   ST_SetSRID(ST_MakePoint(-8.8, 39.5), 4326), $3)
           RETURNING id`,
          [tenant.tenantId, "Public report: pothole", tenant.userId],
        );
        return result.rows[0]!.id;
      },
    );
  }

  it("lists only the caller's tenant records", async () => {
    await seedIncident(test.built.pool, alpha, "Alpha fire");
    await seedIncident(test.built.pool, beta, "Beta flood");
    const response = await test.built.app.inject({
      method: "GET",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ title: string }> };
    expect(body.items.map((item) => item.title)).toEqual(["Alpha fire"]);
  });

  it("cannot read or update another tenant's incident by id", async () => {
    const betaId = await seedIncident(test.built.pool, beta, "Beta fire");
    const read = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${betaId}`,
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(read.statusCode).toBe(404);
    const update = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${betaId}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "resolved", expectedVersion: 1 },
    });
    expect(update.statusCode).toBe(404);
  });

  it("keeps a created incident and its outbox event in the same tenant scope", async () => {
    const response = await createIncident(alphaToken, "Alpha incident");
    expect(response.statusCode).toBe(201);
    const created = response.json() as { id: string; version: number };
    expect(created.version).toBe(1);

    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (await client.query<{ payload: unknown }>("SELECT payload FROM outbox")).rows,
    );
    expect(events).toHaveLength(1);
    const event = eventEnvelopeSchema.parse(events[0]!.payload);
    expect(event.tenantId).toBe(alpha.tenantId);
    expect(event.eventType).toBe("operations.incident.created");
    expect(event.aggregate.id).toBe(created.id);

    const otherTenant = await withTenantTransaction(
      test.built.pool,
      { tenantId: beta.tenantId, actorId: beta.userId },
      async (client) =>
        (await client.query("SELECT id FROM outbox")).rowCount,
    );
    expect(otherTenant).toBe(0);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(
      test.keys,
      alpha,
      ["incidents:read"],
      "viewer",
    );
    const response = await createIncident(viewerToken, "Viewer attempt");
    expect(response.statusCode).toBe(403);
  });

  it("rejects missing or invalid credentials", async () => {
    const missing = await test.built.app.inject({ method: "GET", url: "/incidents" });
    expect(missing.statusCode).toBe(401);
    const invalid = await test.built.app.inject({
      method: "GET",
      url: "/incidents",
      headers: { authorization: "Bearer not-a-token" },
    });
    expect(invalid.statusCode).toBe(401);
  });

  it("enforces optimistic concurrency", async () => {
    const created = (await createIncident(alphaToken, "Concurrent incident")).json() as {
      id: string;
    };
    const first = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${created.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "active", expectedVersion: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { version: number }).version).toBe(2);
    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${created.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "resolved", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("paginates with a stable cursor", async () => {
    for (const title of ["One", "Two", "Three"]) {
      await createIncident(alphaToken, title);
    }
    const firstPage = await test.built.app.inject({
      method: "GET",
      url: "/incidents?limit=2",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    const first = firstPage.json() as {
      items: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const secondPage = await test.built.app.inject({
      method: "GET",
      url: `/incidents?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`,
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    const second = secondPage.json() as { items: Array<{ id: string }>; nextCursor: string | null };
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.items, ...second.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("records creation and status changes in a tenant-scoped history", async () => {
    const created = (await createIncident(alphaToken, "History incident")).json() as {
      id: string;
    };
    await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${created.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "active", expectedVersion: 1 },
    });
    const history = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${created.id}/history`,
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(history.statusCode).toBe(200);
    const items = (
      history.json() as {
        items: Array<{ action: string; fromStatus: string | null; toStatus: string }>;
      }
    ).items;
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      action: "created",
      fromStatus: null,
      toStatus: "reported",
    });
    expect(items[1]).toMatchObject({
      action: "status_changed",
      fromStatus: "reported",
      toStatus: "active",
    });
    const betaToken = await tokenFor(test.keys, beta, ["incidents:read"], "viewer");
    const crossTenant = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${created.id}/history`,
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect(crossTenant.statusCode).toBe(404);
  });

  it("publishes a located staff incident as a sanitized public pin", async () => {
    const geometry = { lon: -8.8, lat: 39.5 };
    const createdResponse = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: {
        title: "Located fire",
        description: "Staff only detail",
        location: "Bridge street 12",
        type: "fire",
        severity: "high",
        geometry,
      },
    });
    expect(createdResponse.statusCode).toBe(201);
    const created = createdResponse.json() as {
      id: string;
      geometry: { lon: number; lat: number } | null;
      source: string;
      reportCategory: string | null;
    };
    expect(created.geometry).toEqual(geometry);
    expect(created.source).toBe("staff");
    expect(created.reportCategory).toBeNull();

    // An unlocated staff incident is never a public pin.
    await createIncident(alphaToken, "Unlocated incident");

    const response = await publicPins("alpha.test");
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("max-age=30");
    const body = response.json() as { items: Array<Record<string, unknown>> };
    expect(body.items).toHaveLength(1);
    const pin = body.items[0]!;
    expect(Object.keys(pin).sort()).toEqual(
      ["geometry", "reference", "severity", "status", "type", "updatedAt"].sort(),
    );
    expect(pin.reference).toBe(created.id);
    expect(pin.type).toBe("fire");
    expect(pin.severity).toBe("high");
    expect(pin.status).toBe("reported");
    expect(pin.geometry).toEqual(geometry);
    expect(typeof pin.updatedAt).toBe("string");
  });

  it("hides a public report until staff activates it and drops it when resolved", async () => {
    const reportId = await seedPublicReport(alpha);
    expect(listedReferences(await publicPins("alpha.test"))).not.toContain(reportId);

    const accepted = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${reportId}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "active", expectedVersion: 1 },
    });
    expect(accepted.statusCode).toBe(200);
    expect(listedReferences(await publicPins("alpha.test"))).toContain(reportId);

    const resolved = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${reportId}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { status: "resolved", expectedVersion: 2 },
    });
    expect(resolved.statusCode).toBe(200);
    expect(listedReferences(await publicPins("alpha.test"))).not.toContain(reportId);
  });

  it("never returns another tenant's pins and fails closed on unknown hosts", async () => {
    // A visible staff pin, not a hidden report: it would leak to beta if the
    // tenant filter were broken.
    const visible = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: {
        title: "Visible alpha pin",
        type: "fire",
        severity: "high",
        geometry: { lon: -8.8, lat: 39.5 },
      },
    });
    expect(visible.statusCode).toBe(201);
    const visibleId = (visible.json() as { id: string }).id;
    expect(listedReferences(await publicPins("alpha.test"))).toContain(
      visibleId,
    );

    const foreign = await publicPins("beta.test");
    expect(foreign.statusCode).toBe(200);
    expect(listedReferences(foreign)).toEqual([]);

    const unknown = await publicPins("unknown.test");
    expect(unknown.statusCode).toBe(404);
  });

  it("updates type, severity and geometry under optimistic concurrency", async () => {
    const created = (
      await createIncident(alphaToken, "Correctable incident")
    ).json() as { id: string };
    const updated = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${created.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: {
        type: "road_closure",
        severity: "critical",
        geometry: { lon: -9.1, lat: 40.2 },
        expectedVersion: 1,
      },
    });
    expect(updated.statusCode).toBe(200);
    const body = updated.json() as {
      type: string;
      severity: string;
      geometry: { lon: number; lat: number } | null;
      status: string;
      version: number;
    };
    expect(body).toMatchObject({
      type: "road_closure",
      severity: "critical",
      geometry: { lon: -9.1, lat: 40.2 },
      status: "reported",
      version: 2,
    });

    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/incidents/${created.id}`,
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { severity: "low", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("accepts road_closure as an incident type", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
      payload: { title: "Closed road", type: "road_closure", severity: "medium" },
    });
    expect(response.statusCode).toBe(201);
    expect((response.json() as { type: string }).type).toBe("road_closure");
  });

  it("rejects an invalid cursor", async () => {
    const response = await test.built.app.inject({
      method: "GET",
      url: "/incidents?cursor=garbage",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(response.statusCode).toBe(400);
  });
});
