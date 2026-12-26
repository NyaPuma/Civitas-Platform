import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { contentUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid article id" } },
      { status: 400 },
    );
  }
  return upstreamJson(`${contentUrl()}/editorial/articles/${id}/revisions`, {
    headers: { authorization: `Bearer ${token}` },
  });
}
