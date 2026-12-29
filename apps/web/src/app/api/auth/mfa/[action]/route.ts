import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const ACTIONS = new Set(["setup", "enable", "disable", "status"]);

async function token(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: { code: "unauthorized", message: "Sign in required" } },
    { status: 401 },
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ action: string }> },
): Promise<NextResponse> {
  const { action } = await params;
  if (!ACTIONS.has(action)) {
    return NextResponse.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  }
  const access = await token();
  if (!access) return unauthorized();
  return upstreamJson(`${identityUrl()}/auth/mfa/${action}`, {
    headers: { authorization: `Bearer ${access}` },
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ action: string }> },
): Promise<NextResponse> {
  const { action } = await params;
  if (!ACTIONS.has(action) || action === "status") {
    return NextResponse.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  }
  const access = await token();
  if (!access) return unauthorized();
  const origin = request.headers.get("origin");
  return upstreamJson(`${identityUrl()}/auth/mfa/${action}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${access}`,
      "content-type": "application/json",
      ...(origin ? { origin } : {}),
    },
    body: await request.text(),
  });
}
