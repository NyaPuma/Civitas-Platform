import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createContentTestApp,
  integrationEnabled,
  migrateContentTestDatabase,
  resetContentTestDatabase,
  tokenFor,
  type ContentTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("portal essentials", () => {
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

  async function createNotice(token = alphaToken) {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/notices",
      headers: auth(token),
      payload: {
        title: "Flood warning for the riverside",
        body: "Avoid the riverside path until further notice.",
        severity: "danger",
        visibility: "public",
        affectedArea: "Riverside and low areas",
        guidance: "Follow Proteção Civil instructions and avoid driving.",
      },
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number };
  }

  it("publishes banner fields (affected area + guidance) publicly only", async () => {
    const notice = await createNotice();
    const publish = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(publish.statusCode).toBe(200);

    const own = await test.built.app.inject({
      method: "GET",
      url: "/public/notices",
      headers: { host: "alpha.test" },
    });
    const ownBody = own.json() as { items: Array<Record<string, unknown>> };
    expect(ownBody.items[0]).toMatchObject({
      severity: "danger",
      affectedArea: "Riverside and low areas",
      guidance: "Follow Proteção Civil instructions and avoid driving.",
    });

    const other = await test.built.app.inject({
      method: "GET",
      url: "/public/notices",
      headers: { host: "beta.test" },
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("freezes an archived edict with a stable hash and serves its certificate", async () => {
    const notice = await createNotice();
    await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    const archived = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: 2 },
    });
    expect(archived.statusCode).toBe(200);
    const archivedBody = archived.json() as {
      archivedAt: string;
      archiveHash: string;
      version: number;
    };
    expect(archivedBody.archiveHash).toMatch(/^[0-9a-f]{64}$/);
    expect(archivedBody.archivedAt).toBeTruthy();

    // Immutable: cannot leave the archive afterwards.
    const resurrect = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "published", expectedVersion: archivedBody.version },
    });
    expect(resurrect.statusCode).toBe(409);

    const cert = await test.built.app.inject({
      method: "GET",
      url: `/public/notices/${notice.id}/certificate`,
      headers: { host: "alpha.test" },
    });
    expect(cert.statusCode).toBe(200);
    expect(cert.json()).toMatchObject({
      id: notice.id,
      archiveHash: archivedBody.archiveHash,
      archivedAt: archivedBody.archivedAt,
    });

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: `/public/notices/${notice.id}/certificate`,
      headers: { host: "beta.test" },
    });
    expect(otherTenant.statusCode).toBe(404);
  });

  it("serves FAQ staff CRUD and publishes only published entries", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/faqs",
      headers: auth(alphaToken),
      payload: {
        question: "How do I report a pothole?",
        answer: "Use the public suggestion form.",
        category: "roads",
        published: true,
      },
    });
    expect(created.statusCode).toBe(201);
    const draft = await test.built.app.inject({
      method: "POST",
      url: "/faqs",
      headers: auth(alphaToken),
      payload: {
        question: "Internal draft question",
        answer: "Not public yet.",
        published: false,
      },
    });
    expect(draft.statusCode).toBe(201);

    const own = await test.built.app.inject({
      method: "GET",
      url: "/public/faqs",
      headers: { host: "alpha.test" },
    });
    const items = (own.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ question: "How do I report a pothole?" });

    const other = await test.built.app.inject({
      method: "GET",
      url: "/public/faqs",
      headers: { host: "beta.test" },
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);

    const denied = await test.built.app.inject({
      method: "POST",
      url: "/faqs",
      headers: auth(alphaToken),
      payload: { question: "x".repeat(3), answer: "short ok", published: false },
    });
    // viewer token cannot write
    const viewerToken = await tokenFor(test.keys, test.alpha, ["content:read"], "viewer");
    const viewerWrite = await test.built.app.inject({
      method: "POST",
      url: "/faqs",
      headers: auth(viewerToken),
      payload: { question: "Viewer question", answer: "Viewer answer text" },
    });
    expect(viewerWrite.statusCode).toBe(403);
    expect(denied.statusCode).toBe(201);
  });

  it("subscribes with consent, rotates the token on re-subscribe and unsubscribes tenant-scoped", async () => {
    const first = await test.built.app.inject({
      method: "POST",
      url: "/public/alert-subscriptions",
      headers: { host: "alpha.test" },
      payload: { email: "Person@Example.pt", parish: "Centro", topics: ["roads"] },
    });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as { unsubscribeToken: string };
    expect(firstBody.unsubscribeToken).toMatch(/^[0-9a-f-]{36}$/);

    const second = await test.built.app.inject({
      method: "POST",
      url: "/public/alert-subscriptions",
      headers: { host: "alpha.test" },
      payload: { email: "person@example.pt", parish: "Centro", topics: ["weather"] },
    });
    const secondBody = second.json() as {
      unsubscribeToken: string;
      subscription: { topics: string[]; email: string };
    };
    expect(secondBody.subscription.email).toBe("person@example.pt");
    expect(secondBody.subscription.topics).toEqual(["weather"]);
    expect(secondBody.unsubscribeToken).not.toBe(firstBody.unsubscribeToken);

    // Old token no longer works; other tenant cannot unsubscribe with the new one.
    const stale = await test.built.app.inject({
      method: "POST",
      url: "/public/alert-subscriptions/unsubscribe",
      headers: { host: "alpha.test" },
      payload: { token: firstBody.unsubscribeToken },
    });
    expect(stale.statusCode).toBe(404);

    const crossTenant = await test.built.app.inject({
      method: "POST",
      url: "/public/alert-subscriptions/unsubscribe",
      headers: { host: "beta.test" },
      payload: { token: secondBody.unsubscribeToken },
    });
    expect(crossTenant.statusCode).toBe(404);

    const unsub = await test.built.app.inject({
      method: "POST",
      url: "/public/alert-subscriptions/unsubscribe",
      headers: { host: "alpha.test" },
      payload: { token: secondBody.unsubscribeToken },
    });
    expect(unsub.statusCode).toBe(204);

    const staffList = await test.built.app.inject({
      method: "GET",
      url: "/alert-subscriptions",
      headers: auth(alphaToken),
    });
    const staffItems = (staffList.json() as { items: Array<Record<string, unknown>> }).items;
    expect(staffItems).toHaveLength(1);
    expect(staffItems[0]).toMatchObject({ status: "unsubscribed" });
    expect(staffItems[0]).not.toHaveProperty("unsubscribeToken");
  });

  it("upserts municipal service status and publishes it per tenant", async () => {
    const upsert = await test.built.app.inject({
      method: "PUT",
      url: "/service-status",
      headers: auth(alphaToken),
      payload: {
        serviceKey: "water-supply",
        label: "Water supply",
        status: "degraded",
        note: "Pressure works in the north zone.",
      },
    });
    expect(upsert.statusCode).toBe(200);
    expect(upsert.json()).toMatchObject({ serviceKey: "water-supply", status: "degraded", version: 1 });

    const again = await test.built.app.inject({
      method: "PUT",
      url: "/service-status",
      headers: auth(alphaToken),
      payload: { serviceKey: "water-supply", label: "Water supply", status: "ok" },
    });
    expect(again.json()).toMatchObject({ status: "ok", version: 2 });

    const pub = await test.built.app.inject({
      method: "GET",
      url: "/public/service-status",
      headers: { host: "alpha.test" },
    });
    const items = (pub.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ serviceKey: "water-supply", status: "ok" });
    expect(items[0]).not.toHaveProperty("version");

    const other = await test.built.app.inject({
      method: "GET",
      url: "/public/service-status",
      headers: { host: "beta.test" },
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
    void betaToken;
  });

  it("filters public events by parish and exports iCal", async () => {
    const created = await test.built.app.inject({
      method: "POST",
      url: "/events",
      headers: auth(alphaToken),
      payload: {
        title: "Parish festival",
        body: "Street festival with music",
        category: "festival",
        startsAt: future(24),
        endsAt: future(30),
        placeLabel: "Main square",
        parish: "Centro",
        accessibility: "Step-free access",
      },
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    const publish = await test.built.app.inject({
      method: "PATCH",
      url: `/events/${id}`,
      headers: auth(alphaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(publish.statusCode).toBe(200);

    const filtered = await test.built.app.inject({
      method: "GET",
      url: "/public/events?parish=Centro",
      headers: { host: "alpha.test" },
    });
    const items = (filtered.json() as { items: Array<Record<string, unknown>> }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ parish: "Centro", accessibility: "Step-free access" });

    const noMatch = await test.built.app.inject({
      method: "GET",
      url: "/public/events?parish=Norte",
      headers: { host: "alpha.test" },
    });
    expect((noMatch.json() as { items: unknown[] }).items).toHaveLength(0);

    const ics = await test.built.app.inject({
      method: "GET",
      url: "/public/events.ics",
      headers: { host: "alpha.test" },
    });
    expect(ics.statusCode).toBe(200);
    expect(String(ics.body)).toContain("BEGIN:VEVENT");
    expect(String(ics.body)).toContain("SUMMARY:Parish festival");
    expect(String(ics.body)).toContain(`UID:${id}@civitas`);
  });
});
