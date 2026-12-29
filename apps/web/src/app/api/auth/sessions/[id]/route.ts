import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const { id } = await params;
  return upstreamJson(`${identityUrl()}/auth/sessions/${id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
}
