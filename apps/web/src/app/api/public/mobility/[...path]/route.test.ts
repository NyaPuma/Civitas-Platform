import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headerState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headerState.values.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({
    get: () => ({ value: "staff-token-must-not-leak" }),
  }),
}));

import { GET } from "./route.ts";

function call(path: string[], query = ""): Promise<Response> {
  return GET(
    new Request(`http://riverton.localhost:3000/api/public/mobility/${path.join("/")}${query}`),
    { params: Promise.resolve({ path }) },
  );
}

interface UpstreamCall {
  url: string;
  headers: Record<string, string>;
}

describe("public mobility BFF", () => {
  const previousOps = process.env.OPERATIONS_URL;
  const previousGeo = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.OPERATIONS_URL = "http://127.0.0.1:4002";
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    headerState.values = new Map([
      ["host", "internal-web:3000"],
      ["x-forwarded-host", "riverton.localhost:3000"],
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousOps === undefined) delete process.env.OPERATIONS_URL;
    else process.env.OPERATIONS_URL = previousOps;
    if (previousGeo === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousGeo;
  });

  async function stubUpstream(status = 200) {
    const calls: UpstreamCall[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
        });
        return new Response(JSON.stringify({ items: [] }), {
          status,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    return calls;
  }

  it("routes public works and school routes to operations without credentials", async () => {
    const calls = await stubUpstream();

    expect((await call(["public-works"])).status).toBe(200);
    expect((await call(["school-routes"])).status).toBe(200);
    expect(calls.map((c) => c.url)).toEqual([
      "http://127.0.0.1:4002/public/public-works",
      "http://127.0.0.1:4002/public/school-routes",
    ]);
    for (const entry of calls) {
      expect(entry.headers.authorization).toBeUndefined();
      expect(entry.headers["x-forwarded-host"]).toBe("riverton.localhost:3000");
    }
  });

  it("routes GTFS and barriers to geospatial, preserving query parameters", async () => {
    const calls = await stubUpstream();

    await call(["gtfs", "stops"], "?q=Pra%C3%A7a");
    await call(["gtfs", "stops", "S1", "departures"], "?after=08:00:00");
    await call(["gtfs", "realtime"]);
    await call(["accessibility-barriers"]);

    expect(calls.map((c) => c.url)).toEqual([
      "http://127.0.0.1:4005/public/gtfs/stops?q=Pra%C3%A7a",
      "http://127.0.0.1:4005/public/gtfs/stops/S1/departures?after=08:00:00",
      "http://127.0.0.1:4005/public/gtfs/realtime",
      "http://127.0.0.1:4005/public/accessibility-barriers",
    ]);
    for (const entry of calls) {
      expect(entry.headers.authorization).toBeUndefined();
    }
  });

  it("routes licence verification to operations with an encoded code", async () => {
    const calls = await stubUpstream();
    expect((await call(["space-licences", "LIC-ABC123"])).status).toBe(200);
    expect(calls[0]?.url).toBe(
      "http://127.0.0.1:4002/public/space-licences/LIC-ABC123",
    );
  });

  it("rejects staff paths, traversal and malformed codes", async () => {
    const calls = await stubUpstream();

    expect((await call(["parking-permits"])).status).toBe(404);
    expect((await call(["..", "public-works"])).status).toBe(400);
    expect((await call(["space-licences", "bad/code"])).status).toBe(400);
    expect((await call(["gtfs", "import"])).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("preserves upstream degraded status instead of fabricating data", async () => {
    await stubUpstream(503);
    expect((await call(["gtfs", "realtime"])).status).toBe(503);
  });
});
