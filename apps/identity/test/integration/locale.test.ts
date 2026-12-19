import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addTenantUser,
  cookiesFrom,
  createIdentityTestApp,
  integrationEnabled,
  migrateIdentityTestDatabase,
  resetIdentityTestDatabase,
  seedTenantUser,
  TEST_PASSWORD,
  type IdentityTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("locale preferences", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let adminToken: string;
  let viewerToken: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  beforeEach(async () => {
    await resetIdentityTestDatabase();
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha",
      domain: "alpha.test",
      email: "admin@alpha.test",
    });
    tenantId = seeded.tenantId;
    await addTenantUser(test.built.pool, tenantId, {
      email: "viewer@alpha.test",
      role: "viewer",
    });
    adminToken = await login("alpha.test", "admin@alpha.test");
    viewerToken = await login("alpha.test", "viewer@alpha.test");
  });

  async function login(host: string, email: string): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { host },
      payload: { email, password: TEST_PASSWORD },
    });
    return cookiesFrom(response).accessToken!;
  }

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("persists the caller's locale and returns it from /auth/me", async () => {
    const before = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: auth(adminToken),
    });
    expect(before.statusCode).toBe(200);
    expect(before.json().locale).toBeNull();

    const updated = await test.built.app.inject({
      method: "PUT",
      url: "/auth/locale",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { locale: "pt-PT" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ locale: "pt-PT" });

    const me = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: auth(adminToken),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().locale).toBe("pt-PT");

    // Only the caller's row changes.
    const viewerMe = await test.built.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: auth(viewerToken),
    });
    expect(viewerMe.json().locale).toBeNull();
  });

  it("rejects an unsupported locale with 400 and an unauthenticated call with 401", async () => {
    const unsupported = await test.built.app.inject({
      method: "PUT",
      url: "/auth/locale",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { locale: "xx-YY" },
    });
    expect(unsupported.statusCode).toBe(400);

    const unauthenticated = await test.built.app.inject({
      method: "PUT",
      url: "/auth/locale",
      headers: { "content-type": "application/json" },
      payload: { locale: "pt-PT" },
    });
    expect(unauthenticated.statusCode).toBe(401);
  });

  it("lets a tenant admin set defaultLocale and rejects a viewer", async () => {
    const viewerWrite = await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: { ...auth(viewerToken), "content-type": "application/json" },
      payload: { defaultLocale: "fr-FR" },
    });
    expect(viewerWrite.statusCode).toBe(403);

    const updated = await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { defaultLocale: "fr-FR" },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ defaultLocale: "fr-FR" });

    const reread = await test.built.app.inject({
      method: "GET",
      url: "/tenant/profile",
      headers: auth(adminToken),
    });
    expect(reread.json().defaultLocale).toBe("fr-FR");
  });

  it("returns defaultLocale on resolve and public tenant info", async () => {
    const initial = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().defaultLocale).toBeNull();

    await test.built.app.inject({
      method: "PUT",
      url: "/tenant/profile",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { defaultLocale: "fr-FR" },
    });

    const resolved = await test.built.app.inject({
      method: "GET",
      url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json().defaultLocale).toBe("fr-FR");

    const publicInfo = await test.built.app.inject({
      method: "GET",
      url: "/public/tenant-info",
      headers: { host: "alpha.test" },
    });
    expect(publicInfo.statusCode).toBe(200);
    expect(publicInfo.json().defaultLocale).toBe("fr-FR");
  });

  it("invalidates the cached host entry after a tenant-profile save", async () => {
    const cached = await createIdentityTestApp({
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    try {
      await seedTenantUser(cached.built.pool, {
        slug: "cacheloc",
        domain: "cacheloc.test",
        email: "admin@cacheloc.test",
      });
      await cached.built.redis!.del("host:cacheloc.test");
      const loginResponse = await cached.built.app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { host: "cacheloc.test" },
        payload: { email: "admin@cacheloc.test", password: TEST_PASSWORD },
      });
      const token = cookiesFrom(loginResponse).accessToken!;
      await cached.built.app.inject({
        method: "GET",
        url: "/internal/tenants/resolve?host=cacheloc.test",
      });
      expect(await cached.built.redis!.get("host:cacheloc.test")).toBeTruthy();

      const updated = await cached.built.app.inject({
        method: "PUT",
        url: "/tenant/profile",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        payload: { defaultLocale: "de-DE" },
      });
      expect(updated.statusCode).toBe(200);
      expect(await cached.built.redis!.get("host:cacheloc.test")).toBeNull();

      const resolved = await cached.built.app.inject({
        method: "GET",
        url: "/internal/tenants/resolve?host=cacheloc.test",
      });
      expect(resolved.json().defaultLocale).toBe("de-DE");
    } finally {
      await cached.built.app.close();
    }
  });

  it("treats a cached host entry without defaultLocale as a cache miss", async () => {
    const cached = await createIdentityTestApp({
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    try {
      const seeded = await seedTenantUser(cached.built.pool, {
        slug: "staleloc",
        domain: "staleloc.test",
        email: "admin@staleloc.test",
      });
      await cached.built.redis!.del("host:staleloc.test");
      const loginResponse = await cached.built.app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { host: "staleloc.test" },
        payload: { email: "admin@staleloc.test", password: TEST_PASSWORD },
      });
      const token = cookiesFrom(loginResponse).accessToken!;
      await cached.built.app.inject({
        method: "PUT",
        url: "/tenant/profile",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        payload: { defaultLocale: "fr-FR" },
      });

      // A payload written before defaultLocale existed has no such key.
      await cached.built.redis!.set(
        "host:staleloc.test",
        JSON.stringify({
          tenantId: seeded.tenantId,
          slug: "staleloc",
          name: "staleloc municipality",
          status: "active",
          branding: {
            accentColor: "#7a2530",
            surfaceTint: "#f6f1e6",
            fontKey: "hyperlegible",
            hasLogo: false,
            logoAlt: null,
            logoVersion: 0,
          },
        }),
      );
      const resolved = await cached.built.app.inject({
        method: "GET",
        url: "/internal/tenants/resolve?host=staleloc.test",
      });
      expect(resolved.statusCode).toBe(200);
      expect(resolved.json().defaultLocale).toBe("fr-FR");
      const rewritten = JSON.parse(
        (await cached.built.redis!.get("host:staleloc.test"))!,
      );
      expect(rewritten.defaultLocale).toBe("fr-FR");
    } finally {
      await cached.built.app.close();
    }
  });
});
