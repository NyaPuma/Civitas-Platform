import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { workerUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

export async function GET(request: Request): Promise<NextResponse> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const search = new URL(request.url).search;
  return upstreamJson(`${workerUrl()}/audit-events${search}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}
