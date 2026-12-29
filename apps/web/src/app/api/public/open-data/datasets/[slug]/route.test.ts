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
  description: null,
  keywords: [],
  categories: [],
  publisher: null,
  spatialCoverage: null,
  temporalCoverage: null,
  licence: "CC0-1.0",
  updateFrequency: "monthly",
  formats: ["geojson"],
  format: "geojson",
  publicationDate: null,
  modificationDate: null,
  publishedAt: null,
};

function context(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

describe("public open data dataset detail BFF", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    headerState.values = new Map([["x-forwarded-host", "catalogue.localhost"]]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("returns only the validated public detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ ...dataset, tenantId: "private", provenance: "private" }),
          { status: 200 },
        ),
      ),
    );
    const response = await GET(
      new Request("http://catalogue.localhost/api/public/open-data/datasets/road-network"),
      context("road-network"),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.slug).toBe("road-network");
    expect(body.tenantId).toBeUndefined();
    expect(body.provenance).toBeUndefined();
  });

  it("preserves a genuine not-found response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("missing", { status: 404 })),
    );
    const response = await GET(
      new Request("http://catalogue.localhost/api/public/open-data/datasets/missing"),
      context("missing"),
    );
    expect(response.status).toBe(404);
  });

  it("rejects an invalid slug without forwarding it", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://catalogue.localhost/api/public/open-data/datasets/not_valid"),
      context("not_valid"),
    );
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
