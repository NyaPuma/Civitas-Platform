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

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; domain: string }> },
): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const { id, domain } = await params;
  return upstreamJson(
    `${identityUrl()}/platform/tenants/${id}/domains/${encodeURIComponent(domain)}/verify`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "{}",
    },
  );
}
