import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

async function host(): Promise<string> {
  const requestHeaders = await headers();
  return requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
}

export async function GET(request: Request): Promise<NextResponse> {
  const search = new URL(request.url).search;
  return upstreamJson(`${operationsUrl()}/public/health/pharmacy-duty${search}`, {
    headers: { "x-forwarded-host": await host() },
  });
}
