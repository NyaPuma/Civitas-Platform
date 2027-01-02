import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookieState = vi.hoisted(() => ({ token: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "civitas_access" && cookieState.token
        ? { value: cookieState.token }
        : undefined,
  }),
}));

import { POST } from "./route.ts";

function uploadRequest(): Request {
  return new Request("http://riverton.localhost:3000/api/geospatial/gtfs/import", {
    method: "POST",
    headers: { "content-type": "application/zip" },
    body: new Uint8Array([80, 75, 3, 4]),
  });
}

describe("GTFS import BFF", () => {
  const previousUrl = process.env.GEOSPATIAL_URL;

  beforeEach(() => {
    process.env.GEOSPATIAL_URL = "http://127.0.0.1:4005";
    cookieState.token = "staff-token";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.GEOSPATIAL_URL;
    else process.env.GEOSPATIAL_URL = previousUrl;
  });

  it("rejects anonymous uploads without calling upstream", async () => {
    cookieState.token = undefined;
    const fetchMock = vi.fn(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST(uploadRequest())).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards the raw ZIP with the staff token and preserves the summary", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ stops: 3, routes: 1, trips: 2, stopTimes: 9 }),
        { status: 201, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(uploadRequest());

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({
      stops: 3,
      routes: 1,
      trips: 2,
      stopTimes: 9,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:4005/gtfs/import");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer staff-token",
    );
    expect((init.headers as Record<string, string>)["content-type"]).toBe(
      "application/zip",
    );
    expect(Buffer.from(init.body as Uint8Array)).toEqual(
      Buffer.from([80, 75, 3, 4]),
    );
  });

  it("preserves upstream rejection of malformed feeds", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 400 })),
    );
    expect((await POST(uploadRequest())).status).toBe(400);
  });
});
