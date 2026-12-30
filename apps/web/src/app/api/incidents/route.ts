import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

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

export async function GET(request: Request): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const search = new URL(request.url).search;
  return upstreamJson(`${operationsUrl()}/incidents${search || "?limit=50"}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  return upstreamJson(`${operationsUrl()}/incidents`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}
