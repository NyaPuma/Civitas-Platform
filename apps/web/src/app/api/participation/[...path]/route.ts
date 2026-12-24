import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { participationUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

/**
 * Authenticated proxy to the participation staff API. It forwards the
 * caller's own access token to `/participation/*` only: the service verifies
 * the principal and the permission on every request, so this route adds no
 * authority of its own and never reaches the public paths.
 */
async function proxy(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const { path } = await context.params;
  if (path.some((segment) => segment === "." || segment === "..")) {
    return NextResponse.json(
      { error: { code: "invalid_path", message: "Invalid path" } },
      { status: 400 },
    );
  }
  const search = new URL(request.url).search;
  const target = `${participationUrl()}/participation/${path
    .map(encodeURIComponent)
    .join("/")}${search}`;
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

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  return proxy(request, context);
}

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  return proxy(request, context);
}

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  return proxy(request, context);
}
