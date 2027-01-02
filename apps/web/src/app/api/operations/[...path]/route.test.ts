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

import { GET } from "./route.ts";

function call(path: string[], query = ""): Promise<Response> {
  return GET(
    new Request(`http://riverton.localhost:3000/api/operations/${path.join("/")}${query}`),
    { params: Promise.resolve({ path }) },
  );
}

describe("operations BFF proxy", () => {
  const previousUrl = process.env.OPERATIONS_URL;

  beforeEach(() => {
    process.env.OPERATIONS_URL = "http://127.0.0.1:4002";
    cookieState.token = "staff-token";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previousUrl === undefined) delete process.env.OPERATIONS_URL;
    else process.env.OPERATIONS_URL = previousUrl;
  });

  it("rejects anonymous requests without calling upstream", async () => {
    cookieState.token = undefined;
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await call(["mobility", "parking-permits"]);

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards mobility requests with the staff token", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await call(["mobility", "parking-permits"], "?limit=10");

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:4002/mobility/parking-permits?limit=10");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer staff-token",
    );
  });

  it("rejects namespaces outside the allowlist", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await call(["incidents"])).status).toBe(400);
    expect((await call(["mobility", "..", "parking-permits"])).status).toBe(400);
    expect((await call([])).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("preserves upstream status codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 403 })),
    );
    expect((await call(["mobility", "parking-permits"])).status).toBe(403);
  });
});
