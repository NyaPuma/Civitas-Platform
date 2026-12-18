import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRedisClient } from "@civitas/service-kit";
import {
  createDocumentsTestApp,
  integrationEnabled,
  migrateDocumentsTestDatabase,
  newTenantFixture,
  tokenFor,
  type DocumentsTestApp,
} from "../helpers.ts";

const redisUrl = process.env.REDIS_URL;

describe.skipIf(!integrationEnabled || !redisUrl)("documents tenant quota", () => {
  let test: DocumentsTestApp;

  beforeAll(async () => {
    await migrateDocumentsTestDatabase();
    test = await createDocumentsTestApp({ rateLimitPerMinute: 5 });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  it("enforces the shared Redis budget under the documents scope", async () => {
    const tenant = newTenantFixture();
    const token = await tokenFor(
      test.keys,
      tenant,
      ["documents:read"],
      "viewer",
    );
    for (let index = 0; index < 5; index += 1) {
      const response = await test.built.app.inject({
        method: "GET",
        url: "/documents",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(200);
    }
    const limited = await test.built.app.inject({
      method: "GET",
      url: "/documents",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThanOrEqual(1);

    const redis = createRedisClient(redisUrl!);
    redis.on("error", () => undefined);
    await redis.connect();
    try {
      const bucket = await redis.hGetAll(`rl:documents:${tenant.tenantId}:http`);
      expect(bucket.tokens).toBeDefined();
    } finally {
      await redis.quit();
    }
  });
});
