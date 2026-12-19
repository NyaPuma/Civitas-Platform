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
import { getTenantBranding, updateTenantBranding } from "../../src/tenant-branding.ts";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082",
  "hex",
);

describe.skipIf(!integrationEnabled)("tenant branding", () => {
  let test: IdentityTestApp;
  let tenantId: string;
  let actorId: string;
  let adminToken: string;
  let operatorToken: string;
  let betaAdminToken: string;

  beforeAll(async () => {
    await migrateIdentityTestDatabase();
    test = await createIdentityTestApp();
  });
  afterAll(async () => { await test?.built.app.close(); });
  beforeEach(async () => {
    await resetIdentityTestDatabase();
    const seeded = await seedTenantUser(test.built.pool, {
      slug: "alpha", domain: "alpha.test", email: "admin@alpha.test",
    });
    tenantId = seeded.tenantId;
    actorId = seeded.userId;
    await addTenantUser(test.built.pool, tenantId, {
      email: "ops@alpha.test", role: "operator",
    });
    await seedTenantUser(test.built.pool, {
      slug: "beta", domain: "beta.test", email: "admin@beta.test",
    });
    adminToken = await login("alpha.test", "admin@alpha.test");
    operatorToken = await login("alpha.test", "ops@alpha.test");
    betaAdminToken = await login("beta.test", "admin@beta.test");
  });

  async function login(host: string, email: string): Promise<string> {
    const response = await test.built.app.inject({
      method: "POST", url: "/auth/login", headers: { host },
      payload: { email, password: TEST_PASSWORD },
    });
    return cookiesFrom(response).accessToken!;
  }

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("returns defaults when the tenant has no branding row", async () => {
    const branding = await getTenantBranding(test.built.pool, tenantId);
    expect(branding).toMatchObject({
      tenantId, accentColor: "#7a2530", surfaceTint: "#f6f1e6",
      fontKey: "hyperlegible", hasLogo: false, logoVersion: 0,
    });
  });

  it("persists an update and reads it back", async () => {
    const updated = await updateTenantBranding(test.built.pool, tenantId, actorId, {
      accentColor: "#35506b", fontKey: "source-serif",
    });
    expect(updated.accentColor).toBe("#35506b");
    expect(updated.fontKey).toBe("source-serif");
    expect((await getTenantBranding(test.built.pool, tenantId)).accentColor).toBe("#35506b");
  });

  it("lets a tenant admin update branding and reflects it on read", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ accentColor: "#35506b" });

    const read = await test.built.app.inject({
      method: "GET", url: "/tenant/branding", headers: auth(adminToken),
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ accentColor: "#35506b" });
  });

  it("rejects a non-admin", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(operatorToken), "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("rejects an unreadable accent with the measured ratio", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { accentColor: "#ffd400" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/contrast/i);
  });

  it("rejects logo alt text outside the logo endpoint", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { logoAlt: "Municipal crest" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.message).toMatch(/\/tenant\/branding\/logo/);
  });

  it("never reaches another tenant", async () => {
    const betaWrite = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(betaAdminToken), "content-type": "application/json" },
      payload: { accentColor: "#2f5d50" },
    });
    expect(betaWrite.statusCode).toBe(200);
    const beta = await test.built.app.inject({
      method: "GET", url: "/tenant/branding", headers: auth(betaAdminToken),
    });
    expect(beta.json().accentColor).toBe("#2f5d50");
    const alpha = await test.built.app.inject({
      method: "GET", url: "/tenant/branding", headers: auth(adminToken),
    });
    expect(alpha.json().accentColor).toBe("#7a2530");
  });

  it("returns branding with the resolved tenant and refreshes after an update", async () => {
    const first = await test.built.app.inject({
      method: "GET", url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect(first.json().branding).toMatchObject({ accentColor: "#7a2530" });

    await test.built.app.inject({
      method: "PUT", url: "/tenant/branding",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { accentColor: "#35506b" },
    });
    const second = await test.built.app.inject({
      method: "GET", url: "/internal/tenants/resolve?host=alpha.test",
    });
    expect(second.json().branding.accentColor).toBe("#35506b");
  });

  it("never serves stale branding from the host cache", async () => {
    // A Redis-backed app: resolve caches host:cache.test, then a branding save
    // must invalidate it.
    const cached = await createIdentityTestApp({
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    try {
      const seeded = await seedTenantUser(cached.built.pool, {
        slug: "cache", domain: "cache.test", email: "admin@cache.test",
      });
      // A previous run can leave the key behind; start from a cold cache.
      await cached.built.redis!.del("host:cache.test");
      const login = await cached.built.app.inject({
        method: "POST", url: "/auth/login", headers: { host: "cache.test" },
        payload: { email: "admin@cache.test", password: TEST_PASSWORD },
      });
      const token = cookiesFrom(login).accessToken!;
      await cached.built.app.inject({
        method: "GET", url: "/internal/tenants/resolve?host=cache.test",
      });
      expect(await cached.built.redis!.get("host:cache.test")).toBeTruthy();

      const updated = await cached.built.app.inject({
        method: "PUT", url: "/tenant/branding",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        payload: { accentColor: "#35506b" },
      });
      expect(updated.statusCode).toBe(200);
      expect(await cached.built.redis!.get("host:cache.test")).toBeNull();
      const resolved = await cached.built.app.inject({
        method: "GET", url: "/internal/tenants/resolve?host=cache.test",
      });
      expect(resolved.json().branding.accentColor).toBe("#35506b");
      expect(seeded.tenantId).toBeTruthy();
    } finally {
      await cached.built.app.close();
    }
  });

  it("treats a cached host entry without branding as a cache miss", async () => {
    const cached = await createIdentityTestApp({
      redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
    });
    try {
      const seeded = await seedTenantUser(cached.built.pool, {
        slug: "stale", domain: "stale.test", email: "admin@stale.test",
      });
      // A payload written before branding existed has no branding key.
      await cached.built.redis!.set(
        "host:stale.test",
        JSON.stringify({
          tenantId: seeded.tenantId,
          slug: "stale",
          name: "stale municipality",
          status: "active",
        }),
      );
      const resolved = await cached.built.app.inject({
        method: "GET", url: "/internal/tenants/resolve?host=stale.test",
      });
      expect(resolved.statusCode).toBe(200);
      expect(resolved.json().branding).toMatchObject({ accentColor: "#7a2530" });
      const rewritten = JSON.parse((await cached.built.redis!.get("host:stale.test"))!);
      expect(rewritten.branding).toBeTruthy();
    } finally {
      await cached.built.app.close();
    }
  });

  it("serves branding on the public tenant info", async () => {
    const response = await test.built.app.inject({
      method: "GET", url: "/public/tenant-info", headers: { host: "alpha.test" },
    });
    expect(response.json().branding).toMatchObject({ fontKey: "hyperlegible" });
  });

  it("uploads a PNG logo with alt text and serves it publicly with an ETag", async () => {
    const upload = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Alpha municipality seal", dataBase64: PNG.toString("base64") },
    });
    expect(upload.statusCode).toBe(200);
    expect(upload.json()).toMatchObject({ hasLogo: true, logoAlt: "Alpha municipality seal", logoVersion: 1 });

    const served = await test.built.app.inject({
      method: "GET", url: "/public/tenant-logo", headers: { host: "alpha.test" },
    });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(served.headers["x-content-type-options"]).toBe("nosniff");
    expect(served.headers.etag).toBeTruthy();
    expect(served.rawPayload.equals(PNG)).toBe(true);

    const cached = await test.built.app.inject({
      method: "GET", url: "/public/tenant-logo",
      headers: { host: "alpha.test", "if-none-match": String(served.headers.etag) },
    });
    expect(cached.statusCode).toBe(304);
  });

  it("rejects bytes that are not the declared image type", async () => {
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Fake", dataBase64: Buffer.from("<svg/>").toString("base64") },
    });
    expect(response.statusCode).toBe(400);
  });

  it("rejects a PNG whose 8-byte signature is incomplete", async () => {
    const fake = Buffer.from(PNG);
    fake[4] = 0x00; // Keeps the first four bytes and a valid IHDR, breaks the signature.
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Fake", dataBase64: fake.toString("base64") },
    });
    expect(response.statusCode).toBe(400);
  });

  it("rejects a logo without alt text and an oversized logo", async () => {
    const noAlt = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "", dataBase64: PNG.toString("base64") },
    });
    expect(noAlt.statusCode).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(65 * 1024)]);
    const oversized = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Big", dataBase64: big.toString("base64") },
    });
    expect(oversized.statusCode).toBe(400);
  });

  it("rejects an image larger than 512x512", async () => {
    const wide = Buffer.from(PNG);
    wide.writeUInt32BE(513, 16);
    const response = await test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Wide", dataBase64: wide.toString("base64") },
    });
    expect(response.statusCode).toBe(400);
  });

  it("replaces a logo, then removes it and stops serving it", async () => {
    const upload = () => test.built.app.inject({
      method: "PUT", url: "/tenant/branding/logo",
      headers: { ...auth(adminToken), "content-type": "application/json" },
      payload: { contentType: "image/png", altText: "Alpha municipality seal", dataBase64: PNG.toString("base64") },
    });
    await upload();
    const replaced = await upload();
    expect(replaced.json()).toMatchObject({ hasLogo: true, logoVersion: 2 });

    const removed = await test.built.app.inject({
      method: "DELETE", url: "/tenant/branding/logo", headers: auth(adminToken),
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json()).toMatchObject({ hasLogo: false, logoAlt: null, logoVersion: 3 });

    const served = await test.built.app.inject({
      method: "GET", url: "/public/tenant-logo", headers: { host: "alpha.test" },
    });
    expect(served.statusCode).toBe(404);
  });
});
