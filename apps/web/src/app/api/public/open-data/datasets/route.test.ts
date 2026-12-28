import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenDataPublicDataset } from "@civitas/contracts";

const headerState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headerState.values.get(name.toLowerCase()) ?? null,
  }),
}));

import { GET } from "./route.ts";

const dataset: OpenDataPublicDataset = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "road-network",
  title: "Road network",
  description: "Public road geometries",
  keywords: ["roads"],
  categories: ["transport"],
  publisher: "Municipal Mapping Office",
  spatialCoverage: [-9.6, 41, -8.4, 41.3],
  temporalCoverage: { start: null, end: null },
  licence: "CC-BY-4.0",
  updateFrequency: "weekly",
  formats: ["geojson"],
  format: "geojson",
  publicationDate: "2026-01-15T10:00:00.000Z",
  modificationDate: "2026-02-01T10:00:00.000Z",
  publishedAt: "2026-01-15T10:00:00.000Z",
};

function request(query = ""): Request {
  return new Request(
    `http://catalogue.localhost:3000/api/public/open-data/datasets${query}`,
  );
}

describe("public open data dataset BFF", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    headerState.values = new Map([
      ["host", "internal-web:3000"],
      ["x-forwarded-host", "catalogue.localhost:3000"],
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("forwards the trusted host and only public filters, then validates the projection", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [{ ...dataset, contact: "must-not-leak@example.pt" }],
          pagination: { total: 1, limit: 10, offset: 20, hasMore: false },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      request("?q=roads&category=transport&keyword=network&limit=10&offset=20"),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.items[0].contact).toBeUndefined();
    expect(body.items[0].title).toBe("Road network");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const target = new URL(url);
    expect(target.pathname).toBe("/public/open-data/datasets");
    expect(target.searchParams.get("q")).toBe("roads");
    expect(target.searchParams.get("category")).toBe("transport");
    expect(target.searchParams.get("keyword")).toBe("network");
    expect(target.searchParams.get("limit")).toBe("10");
    expect(target.searchParams.get("offset")).toBe("20");
    expect(init.headers).toEqual({
      "x-forwarded-host": "catalogue.localhost:3000",
    });
    expect(init.headers).not.toHaveProperty("authorization");
  });

  it("returns an explicit unavailable response for an upstream failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "upstream_error" },
    });
  });

  it("does not turn a malformed upstream payload into an empty catalogue", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ items: [{ title: "incomplete" }] }), {
          status: 200,
        }),
      ),
    );
    const response = await GET(request());
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: { code: "upstream_invalid" },
    });
  });

  it("rejects invalid pagination before calling the upstream", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await GET(request("?limit=101"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
