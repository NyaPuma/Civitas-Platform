import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";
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

export async function PUT(request: Request): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  return upstreamJson(`${identityUrl()}/tenant/branding/logo`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}

export async function DELETE(): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  return upstreamJson(`${identityUrl()}/tenant/branding/logo`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
}
