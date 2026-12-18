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
    test = await createOperationsTestApp();
    alpha = newTenantFixture();
    beta = newTenantFixture();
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

  it("rejects an invalid cursor", async () => {
    const response = await test.built.app.inject({
      method: "GET",
      url: "/incidents?cursor=garbage",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(response.statusCode).toBe(400);
  });
});
