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

function context(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

describe("public open data resource proxy allowlist", () => {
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

  it("proxies only the matching public DCAT resource", async () => {
    const fetchMock = vi.fn(async () =>
      new Response("{}", {
        status: 200,
        headers: { "content-type": "application/ld+json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://public.localhost/api/public/open-data/dcat/datasets/roads"),
      context(["dcat", "datasets", "roads"]),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/ld+json");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/public/open-data/dcat/datasets/roads");
    expect(init.headers).toEqual({ "x-forwarded-host": "public.localhost" });
  });

  it("normalizes valid OGC item queries and rejects invalid ones", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request(
        "http://public.localhost/api/public/open-data/ogc/collections/roads/items?bbox=-9.6,41,-8.4,41.3&datetime=2024-01-01/2024-12-31&limit=10&offset=20",
      ),
      context(["ogc", "collections", "roads", "items"]),
    );
    expect(response.status).toBe(200);
    const [url] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const target = new URL(url);
    expect(target.searchParams.get("bbox")).toBe("-9.6,41,-8.4,41.3");
    expect(target.searchParams.get("datetime")).toBe("2024-01-01/2024-12-31");
    expect(target.searchParams.get("limit")).toBe("10");
    expect(target.searchParams.get("offset")).toBe("20");

    const invalid = await GET(
      new Request(
        "http://public.localhost/api/public/open-data/ogc/collections/roads/items?datetime=not-a-date",
      ),
      context(["ogc", "collections", "roads", "items"]),
    );
    expect(invalid.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not turn the catch-all into an internal proxy", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://public.localhost/api/public/open-data/datasets/roads/private"),
      context(["datasets", "roads", "private"]),
    );
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
