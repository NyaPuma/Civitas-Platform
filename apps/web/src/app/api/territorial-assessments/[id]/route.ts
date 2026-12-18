import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function invalidId(): NextResponse {
  return NextResponse.json(
    { error: { code: "invalid_request", message: "Invalid assessment id" } },
    { status: 400 },
  );
}

export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const token = await accessToken();
  if (!token) return unauthorized();
  if (!UUID.test(id)) return invalidId();
  return upstreamJson(`${geospatialUrl()}/territorial-assessments/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function PATCH(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const token = await accessToken();
  if (!token) return unauthorized();
  if (!UUID.test(id)) return invalidId();
  return upstreamJson(`${geospatialUrl()}/territorial-assessments/${id}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}
