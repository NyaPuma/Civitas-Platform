import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenDataDataset, SessionUser } from "@civitas/contracts";

const authState = vi.hoisted(() => ({
  session: null as SessionUser | null,
  token: null as string | null,
}));

vi.mock("@/lib/session", () => ({
  ACCESS_COOKIE: "civitas_access",
  getSession: async () => authState.session,
  getAccessToken: async () => authState.token,
}));

import { GET, POST } from "./route.ts";

const layerId = "11111111-1111-4111-8111-111111111111";
const dataset: OpenDataDataset = {
  id: "22222222-2222-4222-8222-222222222222",
  tenantId: "33333333-3333-4333-8333-333333333333",
  slug: "road-network",
  title: "Road network",
  description: null,
  layerId,
  keywords: [],
  categories: [],
  publisher: null,
  contact: null,
  spatialCoverage: null,
  temporalCoverage: null,
  licence: "CC-BY-4.0",
  updateFrequency: "weekly",
  formats: ["geojson"],
  format: "geojson",
  publicationDate: null,
  modificationDate: null,
  provenance: null,
  allowedProperties: [],
  status: "draft",
  version: 1,
  publishedAt: null,
  withdrawnAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function session(permissions: string[]): SessionUser {
  return {
    id: "44444444-4444-4444-8444-444444444444",
    email: "staff@example.pt",
    displayName: "Staff",
    tenantId: dataset.tenantId,
    tenantSlug: "example",
    tenantName: "Example",
    role: "operator",
    permissions,
    platformAdmin: false, mfaEnabled: false,
    locale: "en-GB",
  };
}

function input() {
  return {
    slug: dataset.slug,
    title: dataset.title,
    description: null,
    layerId,
    keywords: [],
    categories: [],
    publisher: null,
    contact: null,
    spatialCoverage: null,
    temporalCoverage: null,
    licence: dataset.licence,
    updateFrequency: dataset.updateFrequency,
    formats: ["geojson"],
    format: "geojson",
    publicationDate: null,
    modificationDate: null,
    provenance: null,
    allowedProperties: [],
  };
}

describe("staff open data dataset BFF", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    authState.session = session(["layers:read", "layers:write"]);
    authState.token = "staff-token";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("requires an existing session", async () => {
    authState.session = null;
    authState.token = null;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://staff.localhost/api/open-data/datasets"),
    );
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("denies a reader without layers:read", async () => {
    authState.session = session([]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://staff.localhost/api/open-data/datasets"),
    );
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards the staff token and validates the staff list response", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [dataset],
          pagination: { total: 1, limit: 50, offset: 0, hasMore: false },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await GET(
      new Request("http://staff.localhost/api/open-data/datasets?limit=50&offset=0"),
    );
    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/open-data/datasets");
    expect(init.headers).toMatchObject({ authorization: "Bearer staff-token" });
    expect((await response.json()).items[0].contact).toBeNull();
  });

  it("denies creation without layers:write", async () => {
    authState.session = session(["layers:read"]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(
      new Request("http://staff.localhost/api/open-data/datasets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input()),
      }),
    );
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates a draft with the validated staff input", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(dataset), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(
      new Request("http://staff.localhost/api/open-data/datasets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input()),
      }),
    );
    expect(response.status).toBe(201);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toMatchObject({ slug: "road-network" });
  });
});
