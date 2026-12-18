import { describe, expect, it } from "vitest";
import { createTenantBulkhead } from "../src/tenant-bulkhead.ts";
import { RateLimitError } from "../src/errors.ts";

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("tenant bulkhead", () => {
  it("bounds concurrency per tenant", async () => {
    const bulkhead = createTenantBulkhead({ maxPerTenant: 2, maxQueuedPerTenant: 10 });
    let active = 0;
    let peak = 0;
    const gate = deferred();
    const tasks = Array.from({ length: 4 }, () =>
      bulkhead.run("tenant-a", async () => {
        active += 1;
        peak = Math.max(peak, active);
        await gate.promise;
        active -= 1;
      }),
    );
    await Promise.resolve();
    gate.resolve();
    await Promise.all(tasks);
    expect(peak).toBe(2);
  });

  it("keeps tenants isolated", async () => {
    const bulkhead = createTenantBulkhead({ maxPerTenant: 1, maxQueuedPerTenant: 0 });
    const gate = deferred();
    const blocking = bulkhead.run("tenant-a", () => gate.promise);
    await expect(
      bulkhead.run("tenant-a", async () => "queued"),
    ).rejects.toThrow(RateLimitError);
    await expect(bulkhead.run("tenant-b", async () => "ok")).resolves.toBe("ok");
    gate.resolve();
    await blocking;
  });

  it("releases slots for later work", async () => {
    const bulkhead = createTenantBulkhead({ maxPerTenant: 1, maxQueuedPerTenant: 1 });
    const first = await bulkhead.run("tenant-a", async () => 1);
    expect(first).toBe(1);
    const results = await Promise.all([
      bulkhead.run("tenant-a", async () => 2),
      bulkhead.run("tenant-a", async () => 3),
    ]);
    expect(results.sort()).toEqual([2, 3]);
  });
});
