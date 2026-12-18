import { describe, expect, it } from "vitest";
import { createTenantQuota } from "../src/tenant-quota.ts";

describe("tenant quota", () => {
  it("allows the burst capacity and then rejects with a retry hint", () => {
    const clock = 0;
    const quota = createTenantQuota({ limitPerMinute: 3, now: () => clock });
    // Capacity is bounded to roughly ten seconds of budget, minimum five.
    for (let index = 0; index < 5; index += 1) {
      expect(quota.consume("tenant-a").allowed).toBe(true);
    }
    const rejected = quota.consume("tenant-a");
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("keeps buckets isolated per tenant", () => {
    const quota = createTenantQuota({ limitPerMinute: 60, now: () => 0 });
    for (let index = 0; index < 10; index += 1) {
      expect(quota.consume("tenant-a").allowed).toBe(true);
    }
    expect(quota.consume("tenant-a").allowed).toBe(false);
    expect(quota.consume("tenant-b").allowed).toBe(true);
  });

  it("refills over time", () => {
    let clock = 0;
    const quota = createTenantQuota({ limitPerMinute: 60, now: () => clock });
    for (let index = 0; index < 10; index += 1) quota.consume("tenant-a");
    expect(quota.consume("tenant-a").allowed).toBe(false);
    clock += 1_000; // one token per second at 60/min
    expect(quota.consume("tenant-a").allowed).toBe(true);
    expect(quota.consume("tenant-a").allowed).toBe(false);
  });

  it("keeps working after idle buckets are swept", () => {
    let clock = 0;
    const quota = createTenantQuota({ limitPerMinute: 60, now: () => clock });
    for (let index = 0; index < 100; index += 1) {
      quota.consume(`tenant-${index}`);
    }
    clock += 180_000;
    quota.consume("fresh-tenant");
    expect(quota.consume("tenant-0").allowed).toBe(true);
  });
});
