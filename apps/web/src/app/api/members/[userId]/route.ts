import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function target(
  segment: { params: Promise<{ userId: string }> },
): Promise<{ id: string } | NextResponse> {
  const { userId } = await segment.params;
  if (!UUID.test(userId)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid user id" } },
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
  return { id: userId };
}

export async function PATCH(
  request: Request,
  segment: { params: Promise<{ userId: string }> },
): Promise<NextResponse> {
  const resolved = await target(segment);
  if (resolved instanceof NextResponse) return resolved;
  const token = (await cookies()).get(ACCESS_COOKIE)!.value;
  return upstreamJson(`${identityUrl()}/members/${resolved.id}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}

export async function DELETE(
  _request: Request,
  segment: { params: Promise<{ userId: string }> },
): Promise<NextResponse> {
  const resolved = await target(segment);
  if (resolved instanceof NextResponse) return resolved;
  const token = (await cookies()).get(ACCESS_COOKIE)!.value;
  return upstreamJson(`${identityUrl()}/members/${resolved.id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
}
