import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { participationUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

/**
 * Authenticated proxy to the participation service's staff assembly API. It
 * forwards the caller's own access token to `/assemblies/*` only: the service
 * verifies `assembly:manage` on every write, so this adds no authority of its
 * own and never reaches the public paths.
 */
export async function proxyAssemblies(
  request: Request,
  path: string[],
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (path.some((segment) => segment === "." || segment === "..")) {
    return NextResponse.json(
      { error: { code: "invalid_path", message: "Invalid path" } },
      { status: 400 },
    );
  }
  const search = new URL(request.url).search;
  const suffix = path.map(encodeURIComponent).join("/");
  const target = `${participationUrl()}/assemblies${suffix ? `/${suffix}` : ""}${search}`;
  const body = request.method === "GET" ? null : await request.text();
  return upstreamJson(target, {
    method: request.method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body } : {}),
  });
}
