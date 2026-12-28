import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headerState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headerState.values.get(name.toLowerCase()) ?? null,
  }),
}));

import { GET } from "./route.ts";

describe("bounded public GeoJSON download proxy", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    headerState.values = new Map([["x-forwarded-host", "public.localhost"]]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("preserves the upstream bounded-download response without credentials", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ status: "queued" }), {
        status: 202,
        headers: {
          "content-type": "application/json",
          location: "http://public.localhost/api/public/open-data/exports/1",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://public.localhost/api/public/open-data/datasets/roads/download"),
      { params: Promise.resolve({ slug: "roads" }) },
    );
    expect(response.status).toBe(202);
    expect(response.headers.get("location")).toContain("/exports/1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/public/open-data/datasets/roads/download");
    expect(init.headers).toEqual({ "x-forwarded-host": "public.localhost" });
    expect(init.headers).not.toHaveProperty("authorization");
  });
});
