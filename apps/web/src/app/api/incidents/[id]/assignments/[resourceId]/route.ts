import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: Request,
  segment: { params: Promise<{ id: string; resourceId: string }> },
): Promise<NextResponse> {
  const { id, resourceId } = await segment.params;
  if (!UUID.test(id) || !UUID.test(resourceId)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid assignment id" } },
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
  const search = new URL(request.url).search;
  return upstreamJson(
    `${operationsUrl()}/incidents/${id}/assignments/${resourceId}${search}`,
    { method: "DELETE", headers: { authorization: `Bearer ${token}` } },
  );
}
