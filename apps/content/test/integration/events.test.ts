import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createContentTestApp,
  integrationEnabled,
  migrateContentTestDatabase,
  resetContentTestDatabase,
  tokenFor,
  type ContentTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("municipal events", () => {
  let test: ContentTestApp;
  let alphaToken: string;
  let betaToken: string;

  beforeAll(async () => {
    await migrateContentTestDatabase();
    test = await createContentTestApp();
    alphaToken = await tokenFor(test.keys, test.alpha);
    betaToken = await tokenFor(test.keys, test.beta);
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetContentTestDatabase();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  const future = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString();

  function eventBody(overrides: Record<string, unknown> = {}) {
    return {
      title: "Neighbourhood fair",
      body: "Stalls and music in the square",
      category: "festival",
      startsAt: future(24),
      endsAt: future(30),
      placeLabel: "Market square",
      geometry: { lon: -8.62, lat: 41.16 },
      ...overrides,
    };
  }

  async function createEvent(
    overrides: Record<string, unknown> = {},
    token = alphaToken,
  ): Promise<{ id: string; version: number; status: string }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/events",
      headers: auth(token),
      payload: eventBody(overrides),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number; status: string };
  }

  async function publish(id: string, version = 1, token = alphaToken) {
    return test.built.app.inject({
      method: "PATCH",
      url: `/events/${id}`,
      headers: auth(token),
      payload: { status: "published", expectedVersion: version },
    });
  }

  async function publicEvents(host = "alpha.test") {
    return test.built.app.inject({
      method: "GET",
      url: "/public/events",
      headers: { host },
    });
  }

  it("creates a published event with geometry visible publicly for its host only", async () => {
    const event = await createEvent();
    expect(event.status).toBe("draft");
    expect((await publish(event.id)).statusCode).toBe(200);

    const own = await publicEvents();
    expect(own.statusCode).toBe(200);
    const body = own.json() as {
      tenantName: string;
      items: Array<Record<string, unknown>>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      id: event.id,
      title: "Neighbourhood fair",
      category: "festival",
      placeLabel: "Market square",
      geometry: { lon: -8.62, lat: 41.16 },
    });

    const other = await publicEvents("beta.test");
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("never exposes drafts publicly", async () => {
    await createEvent({ title: "Draft fair" });
    const response = await publicEvents();
    expect((response.json() as { items: unknown[] }).items).toHaveLength(0);
    expect(JSON.stringify(response.json())).not.toContain("Draft fair");
  });

  it("expires events from the public list at ends_at", async () => {
    const event = await createEvent({
      startsAt: new Date(Date.now() - 7_200_000).toISOString(),
      endsAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    expect((await publish(event.id)).statusCode).toBe(200);
    const response = await publicEvents();
    expect((response.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("scopes the staff list to the tenant and rejects cross-tenant updates", async () => {
    const event = await createEvent();
    const own = await test.built.app.inject({
      method: "GET",
      url: "/events",
      headers: auth(alphaToken),
    });
    expect((own.json() as { items: unknown[] }).items).toHaveLength(1);
    const other = await test.built.app.inject({
      method: "GET",
      url: "/events",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);

    const cross = await publish(event.id, 1, betaToken);
    expect(cross.statusCode).toBe(404);
  });

  it("rejects writes from a read-only role and stale versions", async () => {
    const viewerToken = await tokenFor(test.keys, test.alpha, ["content:read"], "viewer");
    const denied = await test.built.app.inject({
      method: "POST",
      url: "/events",
      headers: auth(viewerToken),
      payload: eventBody(),
    });
    expect(denied.statusCode).toBe(403);

    const event = await createEvent();
    expect((await publish(event.id)).statusCode).toBe(200);
    const stale = await publish(event.id, 1);
    expect(stale.statusCode).toBe(409);
  });

  it("rejects a window whose end is not after its start", async () => {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/events",
      headers: auth(alphaToken),
      payload: eventBody({ startsAt: future(30), endsAt: future(24) }),
    });
    expect(response.statusCode).toBe(400);
  });

  it("fails closed for an unknown host", async () => {
    const response = await publicEvents("unknown.test");
    expect(response.statusCode).toBe(404);
  });
});
