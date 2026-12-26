import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersState = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headersState.values.get(name.toLowerCase()) ?? null,
  }),
}));

import { GET } from "./route.ts";

const cycleId = "11111111-1111-4111-8111-111111111111";

function requestWith(query: string): Request {
  return new Request(`http://riverton.localhost:3000/api/voter/login${query}`);
}

describe("GET /api/voter/login", () => {
  const previousParticipationUrl = process.env.PARTICIPATION_URL;

  beforeEach(() => {
    process.env.PARTICIPATION_URL = "http://127.0.0.1:4008";
    headersState.values = new Map([
      ["host", "riverton.localhost:3000"],
      ["x-forwarded-proto", "http"],
    ]);
  });

  afterEach(() => {
    if (previousParticipationUrl === undefined) {
      delete process.env.PARTICIPATION_URL;
    } else {
      process.env.PARTICIPATION_URL = previousParticipationUrl;
    }
  });

  it("answers 400 when cycleId is missing or not a uuid", async () => {
    for (const query of ["", "?cycleId=not-a-uuid", "?cycleId="]) {
      const response = await GET(requestWith(query));
      expect(response.status, query).toBe(400);
    }
  });

  it("redirects to the participation login preserving the tenant host", async () => {
    const response = await GET(requestWith(`?cycleId=${cycleId}`));
    expect(response.status).toBe(302);
    const target = new URL(response.headers.get("location") ?? "");
    expect(target.hostname).toBe("riverton.localhost");
    expect(target.port).toBe("4008");
    expect(target.pathname).toBe("/public/voter/login");
    expect(target.searchParams.get("cycleId")).toBe(cycleId);
    expect(target.searchParams.get("returnTo")).toBe(
      `http://riverton.localhost:3000/participation/${cycleId}`,
    );
  });
});
