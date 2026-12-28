import { describe, expect, it } from "vitest";
import { createServiceApp } from "../src/server.ts";
import { createTenantQuota } from "../src/tenant-quota.ts";
import type { TokenVerifier } from "../src/auth.ts";

const verifyToken = (async () => ({ tid: "tenant-a" })) as unknown as TokenVerifier;

describe("quota-exempt routes", () => {
  it("never consume tenant quota while other routes still do", async () => {
    const { app } = await createServiceApp({
      service: "test",
      tenantQuota: createTenantQuota({ limitPerMinute: 6 }),
      verifyToken,
      quotaExemptRoutes: ["/auth/me"],
    });
    app.get("/auth/me", async () => ({ ok: true }));
    app.get("/work", async () => ({ ok: true }));
    await app.ready();
    const headers = { authorization: "Bearer test" };

    // Burst capacity at this limit is 5; 8 exempt calls all pass.
    for (let i = 0; i < 8; i += 1) {
      const res = await app.inject({ method: "GET", url: "/auth/me", headers });
      expect(res.statusCode).toBe(200);
    }
    // The non-exempt route still exhausts its burst and then 429s.
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const res = await app.inject({ method: "GET", url: "/work", headers });
      statuses.push(res.statusCode);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429]);
    await app.close();
  });
});
