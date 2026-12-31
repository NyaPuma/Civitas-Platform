import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { participationUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

export async function GET(): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  return upstreamJson(`${participationUrl()}/public/transparency`, {
    headers: { "x-forwarded-host": host },
  });
}
