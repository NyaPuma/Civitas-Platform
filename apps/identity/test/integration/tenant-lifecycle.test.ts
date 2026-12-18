import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  cookiesFrom,
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("tenant lifecycle", () => {
  let test: IdentityTestApp;
  let alphaId: string;
  let platformHost: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetIdentityTestDatabase();
    platformHost = "control.test";
    await seedTenantUser(test.built.pool, {
      slug: "control",
      domain: platformHost,
      email: "platform@control.test",
      platformAdmin: true,
    });
    const alpha = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    alphaId = alpha.tenantId;
  });

  async function login(host: string, email: string) {
    return test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host },
      payload: { email, password: TEST_PASSWORD },
    });
  }

  async function platformToken(): Promise<string> {
    const response = await login(platformHost, "platform@control.test");
    expect(response.statusCode).toBe(200);
    return cookiesFrom(response).accessToken!;
  }

  async function setStatus(
    tenantId: string,
    status: "active" | "suspended",
    token?: string,
  ) {
    return test.built.app.inject({
      method: "PATCH",
      url: `/platform/tenants/${tenantId}/status`,
      headers: { authorization: `Bearer ${token ?? (await platformToken())}` },
      payload: { status },
    });
  }

  it("suspends and reactivates a tenant, blocking its members", async () => {
    // Warm the host -> tenant cache first so the invalidation path is exercised.
    expect((await login("alpha.test", "admin@alpha.test")).statusCode).toBe(200);
    const suspended = await setStatus(alphaId, "suspended");
    expect(suspended.statusCode).toBe(200);
    expect((suspended.json() as { status: string }).status).toBe("suspended");

    const resolved = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect((resolved.json() as { status: string }).status).toBe("suspended");
    expect((await login("alpha.test", "admin@alpha.test")).statusCode).toBe(403);

    const reactivated = await setStatus(alphaId, "active");
    expect(reactivated.statusCode).toBe(200);
    expect((await login("alpha.test", "admin@alpha.test")).statusCode).toBe(200);
  });

  it("invalidates existing sessions on suspension (refresh and me)", async () => {
    const session = await login("alpha.test", "admin@alpha.test");
    expect(session.statusCode).toBe(200);
    const cookies = cookiesFrom(session);

    await setStatus(alphaId, "suspended");

    const me = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${cookies.accessToken}` },
    });
    expect(me.statusCode).toBe(401);

    const refresh = await test.built.app.inject({
      method: "POST",
      url: "/auth/refresh",
      headers: { cookie: `civitas_refresh=${cookies.refreshToken}` },
    });
    expect(refresh.statusCode).toBe(401);

    await setStatus(alphaId, "active");
    expect((await login("alpha.test", "admin@alpha.test")).statusCode).toBe(200);
  });

  it("requires a platform administrator", async () => {
    const tenantAdmin = cookiesFrom(
      await login("alpha.test", "admin@alpha.test"),
    ).accessToken!;
    const response = await setStatus(alphaId, "suspended", tenantAdmin);
    expect(response.statusCode).toBe(403);
  });

  it("lists tenants with domains for platform administrators only", async () => {
    const token = await platformToken();
    const list = await test.built.app.inject({
      method: "GET",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.statusCode).toBe(200);
    const items = (
      list.json() as {
        items: Array<{ slug: string; status: string; domains: string[] }>;
      }
    ).items;
    expect(items.map((item) => item.slug).sort()).toEqual(["alpha", "control"]);
    expect(items.find((item) => item.slug === "alpha")?.domains).toEqual([
      "alpha.test",
    ]);
    expect(items.find((item) => item.slug === "alpha")?.status).toBe("active");

    const tenantAdmin = cookiesFrom(
      await login("alpha.test", "admin@alpha.test"),
    ).accessToken!;
    const forbidden = await test.built.app.inject({
      method: "GET",
      url: "/platform/tenants",
      headers: { authorization: `Bearer ${tenantAdmin}` },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it("validates the tenant and the status", async () => {
    const unknown = await setStatus(
      "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
      "suspended",
    );
    expect(unknown.statusCode).toBe(404);
    const token = await platformToken();
    const invalid = await test.built.app.inject({
      method: "PATCH",
      url: `/platform/tenants/${alphaId}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "deleted" },
    });
    expect(invalid.statusCode).toBe(400);
  });
});
