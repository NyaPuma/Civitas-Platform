import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eventEnvelopeSchema } from "@civitas/contracts";
import { withTenantTransaction } from "@civitas/db";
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

describe.skipIf(!integrationEnabled)("operations resources", () => {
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

  const auth = () => ({ authorization: `Bearer ${alphaToken}` });

  async function create(
    body: Record<string, unknown> = {
      name: "Engine 1",
      kind: "vehicle",
      category: "fire",
    },
  ): Promise<{ id: string; status: string; version: number }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/resources",
      headers: auth(),
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; status: string; version: number };
  }

  it("creates a resource and publishes an outbox event", async () => {
    const resource = await create();
    expect(resource.status).toBe("available");
    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (
          await client.query<{ payload: unknown }>(
            "SELECT payload FROM outbox WHERE event_type LIKE 'operations.resource.%'",
          )
        ).rows,
    );
    expect(events).toHaveLength(1);
    const envelope = eventEnvelopeSchema.parse(events[0]!.payload);
    expect(envelope.eventType).toBe("operations.resource.created");
    expect(envelope.tenantId).toBe(alpha.tenantId);
    expect(envelope.aggregate.id).toBe(resource.id);
  });

  it("filters the resource list by kind and status", async () => {
    await create({ name: "Engine 1", kind: "vehicle", category: "fire" });
    const team = await create({ name: "Rescue team", kind: "team", category: "rescue" });
    await test.built.app.inject({
      method: "PATCH",
      url: `/resources/${team.id}`,
      headers: auth(),
      payload: { status: "assigned", expectedVersion: 1 },
    });
    const vehicles = await test.built.app.inject({
      method: "GET",
      url: "/resources?kind=vehicle",
      headers: auth(),
    });
    expect(
      (vehicles.json() as { items: Array<{ kind: string }> }).items.map((item) => item.kind),
    ).toEqual(["vehicle"]);
    const assigned = await test.built.app.inject({
      method: "GET",
      url: "/resources?status=assigned",
      headers: auth(),
    });
    expect(
      (assigned.json() as { items: Array<{ id: string }> }).items.map((item) => item.id),
    ).toEqual([team.id]);
  });

  it("does not expose another tenant's resources", async () => {
    const created = await create();
    const betaToken = await tokenFor(test.keys, beta);
    const list = await test.built.app.inject({
      method: "GET",
      url: "/resources",
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect((list.json() as { items: unknown[] }).items).toHaveLength(0);
    const patch = await test.built.app.inject({
      method: "PATCH",
      url: `/resources/${created.id}`,
      headers: { authorization: `Bearer ${betaToken}` },
      payload: { status: "assigned", expectedVersion: 1 },
    });
    expect(patch.statusCode).toBe(404);
  });

  it("enforces optimistic concurrency on status changes", async () => {
    const resource = await create();
    const first = await test.built.app.inject({
      method: "PATCH",
      url: `/resources/${resource.id}`,
      headers: auth(),
      payload: { status: "assigned", expectedVersion: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { version: number }).version).toBe(2);
    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/resources/${resource.id}`,
      headers: auth(),
      payload: { status: "out_of_service", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(
      test.keys,
      alpha,
      ["resources:read"],
      "viewer",
    );
    const response = await test.built.app.inject({
      method: "POST",
      url: "/resources",
      headers: { authorization: `Bearer ${viewerToken}` },
      payload: { name: "Viewer resource", kind: "equipment", category: "tools" },
    });
    expect(response.statusCode).toBe(403);
  });
});
