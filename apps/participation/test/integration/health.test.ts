import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParticipationTestApp, integrationEnabled, migrateParticipationTestDatabase, type ParticipationTestApp } from "../helpers.ts";

describe.skipIf(!integrationEnabled)("participation service", () => {
  let test: ParticipationTestApp;
  beforeAll(async () => { await migrateParticipationTestDatabase(); test = await createParticipationTestApp(); });
  afterAll(async () => { await test?.built.app.close(); });
  it("answers health", async () => {
    const response = await test.built.app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json().service).toBe("participation");
  });
});
