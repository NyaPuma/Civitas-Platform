import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headerState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => headerState.values.get(name.toLowerCase()) ?? null,
  }),
}));

import {
  loadPublicOpenDataDatasets,
  loadPublicOpenDataDataset,
  loadStaffOpenDataDatasets,
} from "./open-data.ts";

describe("server open data loaders", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    headerState.values = new Map([
      ["host", "internal:3000"],
      ["x-forwarded-host", "public.localhost"],
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("forwards the trusted host and validates a public list", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [],
          pagination: { total: 0, limit: 50, offset: 0, hasMore: false },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadPublicOpenDataDatasets({ q: "roads" });
    expect(result.kind).toBe("ok");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/public/open-data/datasets");
    expect(new URL(url).searchParams.get("q")).toBe("roads");
    expect(init.headers).toEqual({ "x-forwarded-host": "public.localhost" });
  });

  it("keeps malformed public responses in the unavailable state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ items: [{}] }), { status: 200 })),
    );
    const result = await loadPublicOpenDataDatasets();
    expect(result).toEqual({ kind: "unavailable", status: 502 });
  });

  it("maps public detail failures to unavailable rather than an empty record", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );
    expect(await loadPublicOpenDataDataset("roads")).toEqual({
      kind: "unavailable",
      status: 503,
    });
  });

  it("uses the staff bearer token only on the staff upstream", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [],
          pagination: { total: 0, limit: 50, offset: 0, hasMore: false },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await loadStaffOpenDataDatasets("staff-token");
    expect(result.kind).toBe("ok");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/open-data/datasets");
    expect(init.headers).toMatchObject({ authorization: "Bearer staff-token" });
    expect(init.headers).not.toHaveProperty("x-forwarded-host");
  });
});
