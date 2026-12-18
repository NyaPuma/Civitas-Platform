import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOperationsTestApp,
  integrationEnabled,
  migrateOperationsTestDatabase,
  newTenantFixture,
  tokenFor,
  type OperationsTestApp,
} from "../helpers.ts";

describe.skipIf(!integrationEnabled)("tenant HTTP quota", () => {
  let test: OperationsTestApp;

  beforeAll(async () => {
    await migrateOperationsTestDatabase();
    test = await createOperationsTestApp({ rateLimitPerMinute: 3 });
  });

  afterAll(async () => {
    await test?.built.app.close();
  });

  it("rejects requests over one tenant's budget without affecting another", async () => {
    const alpha = newTenantFixture();
    const beta = newTenantFixture();
    const alphaToken = await tokenFor(test.keys, alpha);
    const betaToken = await tokenFor(test.keys, beta);

    // Capacity is max(5, limit/6) -> five requests for a limit of 3/min.
    for (let index = 0; index < 5; index += 1) {
      const response = await test.built.app.inject({
        method: "GET",
        url: "/incidents",
        headers: { authorization: `Bearer ${alphaToken}` },
      });
      expect(response.statusCode).toBe(200);
    }

    const limited = await test.built.app.inject({
      method: "GET",
      url: "/incidents",
      headers: { authorization: `Bearer ${alphaToken}` },
    });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect((limited.json() as { error: { code: string } }).error.code).toBe(
      "rate_limited",
    );

    const otherTenant = await test.built.app.inject({
      method: "GET",
      url: "/incidents",
      headers: { authorization: `Bearer ${betaToken}` },
    });
    expect(otherTenant.statusCode).toBe(200);
  });
});
