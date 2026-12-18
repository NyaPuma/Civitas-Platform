import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createRedisClient } from "../src/redis.ts";
import { createRedisTenantQuota } from "../src/tenant-quota.ts";

const redisUrl = process.env.REDIS_URL;

describe.skipIf(!redisUrl)("redis tenant quota", () => {
  it("enforces one global budget across two replicas", async () => {
    const redis = createRedisClient(redisUrl!);
    redis.on("error", () => undefined);
    await redis.connect();
    try {
      const tenantId = randomUUID();
      const replicaA = createRedisTenantQuota({
        redis,
        limitPerMinute: 60,
        keyPrefix: "test-rl",
      });
      const replicaB = createRedisTenantQuota({
        redis,
        limitPerMinute: 60,
        keyPrefix: "test-rl",
      });
      // Capacity is max(5, limit/6) = 10 shared tokens.
      for (let index = 0; index < 6; index += 1) {
        expect((await replicaA.consume(tenantId)).allowed).toBe(true);
      }
      for (let index = 0; index < 4; index += 1) {
        expect((await replicaB.consume(tenantId)).allowed).toBe(true);
      }
      const rejected = await replicaB.consume(tenantId);
      expect(rejected.allowed).toBe(false);
      expect(rejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    } finally {
      await redis.quit();
    }
  });

  it("keeps tenants isolated across replicas", async () => {
    const redis = createRedisClient(redisUrl!);
    redis.on("error", () => undefined);
    await redis.connect();
    try {
      const noisyTenant = randomUUID();
      const otherTenant = randomUUID();
      const replica = createRedisTenantQuota({
        redis,
        limitPerMinute: 60,
        keyPrefix: "test-rl",
      });
      for (let index = 0; index < 12; index += 1) {
        await replica.consume(noisyTenant);
      }
      expect((await replica.consume(noisyTenant)).allowed).toBe(false);
      expect((await replica.consume(otherTenant)).allowed).toBe(true);
    } finally {
      await redis.quit();
    }
  });
});
