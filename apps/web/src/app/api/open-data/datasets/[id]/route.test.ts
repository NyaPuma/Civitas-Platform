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

import { PATCH } from "./route.ts";
import { POST as publish } from "./publish/route.ts";
import { POST as withdraw } from "./withdraw/route.ts";

const id = "22222222-2222-4222-8222-222222222222";
const dataset: OpenDataDataset = {
  id,
  tenantId: "33333333-3333-4333-8333-333333333333",
  slug: "road-network",
  title: "Road network",
  description: null,
  layerId: "11111111-1111-4111-8111-111111111111",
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
  version: 2,
  publishedAt: null,
  withdrawnAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const session: SessionUser = {
  id: "44444444-4444-4444-8444-444444444444",
  email: "staff@example.pt",
  displayName: "Staff",
  tenantId: dataset.tenantId,
  tenantSlug: "example",
  tenantName: "Example",
  role: "operator",
  permissions: ["layers:read", "layers:write"],
  platformAdmin: false, mfaEnabled: false,
  locale: "en-GB",
};

function context() {
  return { params: Promise.resolve({ id }) };
}

function request(body: unknown): Request {
  return new Request(`http://staff.localhost/api/open-data/datasets/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("versioned staff open data actions", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    authState.session = session;
    authState.token = "staff-token";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("updates metadata with expectedVersion", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ...dataset, version: 3 }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await PATCH(
      request({ title: "Updated roads", expectedVersion: 2 }),
      context(),
    );
    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe(`/open-data/datasets/${id}`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({
      title: "Updated roads",
      expectedVersion: 2,
    });
  });

  it("rejects an update without a usable expectedVersion", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await PATCH(request({ title: "Updated roads" }), context());
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["publish", publish],
    ["withdraw", withdraw],
  ] as const)("forwards the %s transition with its version", async (action, handler) => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(dataset), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const actionRequest = new Request(
      `http://staff.localhost/api/open-data/datasets/${id}/${action}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: 2 }),
      },
    );
    const response = await handler(actionRequest, context());
    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).pathname).toBe(`/open-data/datasets/${id}/${action}`);
    expect(JSON.parse(String(init.body))).toEqual({ expectedVersion: 2 });
  });
});
