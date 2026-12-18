import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function context(
  segment: { params: Promise<{ id: string }> },
): Promise<{ id: string; token: string } | NextResponse> {
  const { id } = await segment.params;
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid incident id" } },
      { status: 400 },
    );
  }
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  return { id, token };
}

export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const resolved = await context(segment);
  if (resolved instanceof NextResponse) return resolved;
  return upstreamJson(
    `${operationsUrl()}/incidents/${resolved.id}/assignments`,
    { headers: { authorization: `Bearer ${resolved.token}` } },
  );
}

export async function POST(
  request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const resolved = await context(segment);
  if (resolved instanceof NextResponse) return resolved;
  return upstreamJson(
    `${operationsUrl()}/incidents/${resolved.id}/assignments`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${resolved.token}`,
        "content-type": "application/json",
      },
      body: await request.text(),
    },
  );
}
