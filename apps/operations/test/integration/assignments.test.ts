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

describe.skipIf(!integrationEnabled)("incident resource assignments", () => {
  let test: OperationsTestApp;
  let alpha: TenantFixture;
  let beta: TenantFixture;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp();
    alpha = newTenantFixture();
    beta = newTenantFixture();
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

  async function createIncident(token: string, title: string): Promise<{ id: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/incidents",
      headers: auth(token),
      payload: { title, type: "fire", severity: "medium" },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  async function createResource(token: string, name: string): Promise<{ id: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/resources",
      headers: auth(token),
      payload: { name, kind: "vehicle", category: "fire" },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string };
  }

  it("assigns a resource, bumping versions and recording history and outbox", async () => {
    const incident = await createIncident(alphaToken, "Assignment incident");
    const resource = await createResource(alphaToken, "Engine 7");
    const response = await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: { resourceId: resource.id, expectedIncidentVersion: 1 },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      incident: { version: number };
      assignment: { resourceName: string };
    };
    expect(body.incident.version).toBe(2);
    expect(body.assignment.resourceName).toBe("Engine 7");

    const assignments = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
    });
    expect(
      (assignments.json() as { items: Array<{ resourceName: string }> }).items.map(
        (item) => item.resourceName,
      ),
    ).toEqual(["Engine 7"]);

    const resources = await test.built.app.inject({
      method: "GET",
      url: "/resources",
      headers: auth(alphaToken),
    });
    const resourceState = (
      resources.json() as { items: Array<{ id: string; status: string; version: number }> }
    ).items.find((item) => item.id === resource.id);
    expect(resourceState?.status).toBe("assigned");
    expect(resourceState?.version).toBe(2);

    const events = await withTenantTransaction(
      test.built.pool,
      { tenantId: alpha.tenantId, actorId: alpha.userId },
      async (client) =>
        (
          await client.query<{ payload: unknown }>(
            "SELECT payload FROM outbox WHERE event_type = 'operations.incident.resource_assigned'",
          )
        ).rows,
    );
    expect(events).toHaveLength(1);
    expect(eventEnvelopeSchema.parse(events[0]!.payload).tenantId).toBe(alpha.tenantId);

    const history = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${incident.id}/history`,
      headers: auth(alphaToken),
    });
    expect(
      (history.json() as { items: Array<{ action: string }> }).items.map(
        (item) => item.action,
      ),
    ).toContain("resource_assigned");
  });

  it("rejects duplicates and stale versions", async () => {
    const incident = await createIncident(alphaToken, "Assignment incident");
    const resource = await createResource(alphaToken, "Engine 7");
    await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: { resourceId: resource.id, expectedIncidentVersion: 1 },
    });
    const duplicate = await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: { resourceId: resource.id, expectedIncidentVersion: 2 },
    });
    expect(duplicate.statusCode).toBe(409);
    const stale = await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: {
        resourceId: (await createResource(alphaToken, "Engine 8")).id,
        expectedIncidentVersion: 1,
      },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("removes an assignment and restores resource availability", async () => {
    const incident = await createIncident(alphaToken, "Assignment incident");
    const resource = await createResource(alphaToken, "Engine 7");
    await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: { resourceId: resource.id, expectedIncidentVersion: 1 },
    });
    const removed = await test.built.app.inject({
      method: "DELETE",
      url: `/incidents/${incident.id}/assignments/${resource.id}?expectedIncidentVersion=2`,
      headers: auth(alphaToken),
    });
    expect(removed.statusCode).toBe(200);
    expect((removed.json() as { incident: { version: number } }).incident.version).toBe(3);
    const resources = await test.built.app.inject({
      method: "GET",
      url: "/resources",
      headers: auth(alphaToken),
    });
    expect(
      (resources.json() as { items: Array<{ id: string; status: string }> }).items.find(
        (item) => item.id === resource.id,
      )?.status,
    ).toBe("available");
    const assignments = await test.built.app.inject({
      method: "GET",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
    });
    expect((assignments.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("does not assign across tenants", async () => {
    const incident = await createIncident(alphaToken, "Assignment incident");
    const betaResource = await createResource(betaToken, "Beta engine");
    const wrongIncident = await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(betaToken),
      payload: { resourceId: betaResource.id, expectedIncidentVersion: 1 },
    });
    expect(wrongIncident.statusCode).toBe(404);
    const wrongResource = await test.built.app.inject({
      method: "POST",
      url: `/incidents/${incident.id}/assignments`,
      headers: auth(alphaToken),
      payload: { resourceId: betaResource.id, expectedIncidentVersion: 1 },
    });
    expect(wrongResource.statusCode).toBe(404);
  });
});
