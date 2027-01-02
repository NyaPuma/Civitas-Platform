import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

/**
 * Authenticated proxy to the operations staff API. Only allowlisted
 * namespaces are reachable here; the service verifies the principal and
 * permission on every request.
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
  const allowed = ["servico", "verticals", "backoffice", "urbanismo", "notifications", "webhooks", "mobility"];
  if (
    path.length === 0 ||
    !allowed.includes(path[0]!) ||
    path.some((segment) => segment === "." || segment === "..")
  ) {
    return NextResponse.json(
      { error: { code: "invalid_path", message: "Invalid path" } },
      { status: 400 },
    );
  }
  const search = new URL(request.url).search;
  const target = `${operationsUrl()}/${path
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
