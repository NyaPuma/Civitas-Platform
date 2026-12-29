import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { contentUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

export async function GET(): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  return upstreamJson(`${contentUrl()}/alert-subscriptions`, {
    headers: { authorization: `Bearer ${token}` },
  });
}
