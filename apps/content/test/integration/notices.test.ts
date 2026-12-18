import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createContentTestApp,
  integrationEnabled,
  migrateContentTestDatabase,
  resetContentTestDatabase,
  tokenFor,
  type ContentTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("public content notices", () => {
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

  async function createNotice(
    body: Record<string, unknown> = { title: "Road closure", body: "Avoid the bridge" },
    token = alphaToken,
  ): Promise<{ id: string; version: number }> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/notices",
      headers: auth(token),
      payload: body,
    });
    expect(response.statusCode).toBe(201);
    return response.json() as { id: string; version: number };
  }

  async function publish(id: string, token = alphaToken): Promise<void> {
    const response = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${id}`,
      headers: auth(token),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(response.statusCode).toBe(200);
  }

  async function publicNotices(host = "alpha.test") {
    const response = await test.built.app.inject({
      method: "GET",
      url: "/public/notices",
      headers: { host },
    });
    return response;
  }

  it("creates and lists notices scoped to the tenant", async () => {
    await createNotice();
    const own = await test.built.app.inject({
      method: "GET",
      url: "/notices",
      headers: auth(alphaToken),
    });
    expect((own.json() as { items: unknown[] }).items).toHaveLength(1);
    const other = await test.built.app.inject({
      method: "GET",
      url: "/notices",
      headers: auth(betaToken),
    });
    expect((other.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("does not let another tenant update the notice", async () => {
    const notice = await createNotice();
    const response = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(betaToken),
      payload: { status: "published", expectedVersion: 1 },
    });
    expect(response.statusCode).toBe(404);
  });

  it("rejects writes from a read-only role", async () => {
    const viewerToken = await tokenFor(test.keys, test.alpha, ["content:read"], "viewer");
    const response = await test.built.app.inject({
      method: "POST",
      url: "/notices",
      headers: auth(viewerToken),
      payload: { title: "Viewer notice", body: "not allowed" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects a stale version", async () => {
    const notice = await createNotice();
    await publish(notice.id);
    const stale = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
  });

  it("exposes only published, public, active notices on the public endpoint", async () => {
    const draft = await createNotice({ title: "Draft notice", body: "draft" });
    const published = await createNotice({ title: "Published notice", body: "published" });
    await publish(published.id);
    const internal = await createNotice({
      title: "Internal notice",
      body: "internal only",
      visibility: "internal",
    });
    await publish(internal.id);
    const expired = await createNotice({
      title: "Expired notice",
      body: "past window",
      startsAt: new Date(Date.now() - 7_200_000).toISOString(),
      endsAt: new Date(Date.now() - 3_600_000).toISOString(),
    });
    await publish(expired.id);

    const response = await publicNotices();
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      tenantName: string;
      items: Array<{ id: string; title: string }>;
    };
    expect(body.tenantName).toBe("Alpha");
    expect(body.items.map((item) => item.title)).toEqual(["Published notice"]);
    expect(JSON.stringify(body)).not.toContain("Internal notice");
    expect(JSON.stringify(body)).not.toContain("Draft notice");
    expect(draft.id).toBeTruthy();
  });

  it("hides a notice after it is archived", async () => {
    const notice = await createNotice();
    await publish(notice.id);
    expect(((await publicNotices()).json() as { items: unknown[] }).items).toHaveLength(1);
    const archived = await test.built.app.inject({
      method: "PATCH",
      url: `/notices/${notice.id}`,
      headers: auth(alphaToken),
      payload: { status: "archived", expectedVersion: 2 },
    });
    expect(archived.statusCode).toBe(200);
    expect(((await publicNotices()).json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("fails closed for an unknown host", async () => {
    const response = await publicNotices("unknown.test");
    expect(response.statusCode).toBe(404);
  });
});
