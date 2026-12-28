import { afterEach, describe, expect, it } from "vitest";
import { createServiceApp } from "../src/server.ts";

describe("GET /metrics bearer gate", () => {
  const previous = process.env.METRICS_TOKEN;
  afterEach(() => {
    if (previous === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = previous;
  });

  it("is open when no token is configured", async () => {
    delete process.env.METRICS_TOKEN;
    const { app } = await createServiceApp({ service: "test" });
    await app.ready();
    const res = await app.inject({ method: "GET", url: "/metrics" });
    expect(res.statusCode).toBe(200);
    await app.close();
  });

  it("requires the configured token", async () => {
    const { app } = await createServiceApp({ service: "test", metricsToken: "s3cret" });
    await app.ready();
    expect((await app.inject({ method: "GET", url: "/metrics" })).statusCode).toBe(401);
    expect(
      (await app.inject({
        method: "GET",
        url: "/metrics",
        headers: { authorization: "Bearer wrong" },
      })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({
        method: "GET",
        url: "/metrics",
        headers: { authorization: "Bearer s3cret" },
      })).statusCode,
    ).toBe(200);
    await app.close();
  });
});
