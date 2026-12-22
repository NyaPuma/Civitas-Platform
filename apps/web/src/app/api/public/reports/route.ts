import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

/**
 * Rate-limit identity to forward. The web server is the only trusted proxy:
 * of an incoming X-Forwarded-For chain only the rightmost hop is the address
 * that proxy actually saw, so the client-supplied prefix is dropped instead
 * of being passed on as identity.
 */
function forwardedClientAddress(chain: string | null): string | null {
  const hops = (chain ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

/**
 * Anonymous citizen report proxy. The tenant is resolved by the operations
 * service from the forwarded host, never from the browser, and one client
 * address is forwarded so the rate limiter sees the citizen, not this server.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const forwardedFor = forwardedClientAddress(
    requestHeaders.get("x-forwarded-for"),
  );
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
