import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

/**
 * Anonymous citizen report proxy. The tenant is resolved by the operations
 * service from the forwarded host, never from the browser, and the original
 * client address is forwarded so the per tenant+IP rate limit sees the
 * citizen, not this server.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const forwardedFor = requestHeaders.get("x-forwarded-for");
  return upstreamJson(`${operationsUrl()}/public/reports`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-host": host,
      ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
    },
    body: await request.text(),
  });
}
