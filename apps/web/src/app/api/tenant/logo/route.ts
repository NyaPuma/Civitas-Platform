import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";

/** Binary proxy for the tenant logo; keeps the public cache headers intact. */
export async function GET(): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const forwarded: Record<string, string> = { "x-forwarded-host": host };
  const ifNoneMatch = requestHeaders.get("if-none-match");
  if (ifNoneMatch) forwarded["if-none-match"] = ifNoneMatch;
  let upstream: Response;
  try {
    upstream = await fetch(`${identityUrl()}/public/tenant-logo`, {
      headers: forwarded,
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "upstream_unavailable",
          message: "Service unavailable",
        },
      },
      { status: 503 },
    );
  }
  const responseHeaders = new Headers();
  for (const name of ["content-type", "etag", "cache-control"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  if (upstream.status === 304) {
    return new NextResponse(null, { status: 304, headers: responseHeaders });
  }
  return new NextResponse(await upstream.arrayBuffer(), {
    status: upstream.status,
    headers: responseHeaders,
  });
}
