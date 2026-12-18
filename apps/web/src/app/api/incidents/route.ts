import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { cookies } from "next/headers";

async function accessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: { code: "unauthorized", message: "Sign in required" } },
    { status: 401 },
  );
}

async function proxyToOperations(
  path: string,
  init: RequestInit,
): Promise<NextResponse> {
  let upstream: Response;
  try {
    upstream = await fetch(`${operationsUrl()}${path}`, {
      ...init,
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Operations service unavailable" } },
      { status: 503 },
    );
  }
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
    },
  });
}

export async function GET(): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  return proxyToOperations("/incidents?limit=50", {
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const body = await request.text();
  return proxyToOperations("/incidents", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body,
  });
}
