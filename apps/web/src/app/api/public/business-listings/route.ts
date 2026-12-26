import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { listPublicBusinessListingsResponseSchema } from "@civitas/contracts";
import { geospatialUrl } from "@/lib/env";

/**
 * Unauthenticated proxy for the public business directory list. The tenant is
 * resolved by the geospatial service from the forwarded host; the payload is
 * re-validated so only the public projection reaches the browser.
 * Supports q, category and parish query filters.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const url = new URL(request.url);
  const query = url.search;
  let upstream: Response;
  try {
    upstream = await fetch(
      `${geospatialUrl()}/public/business-listings${query}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
  } catch {
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Service unavailable" } },
      { status: 503 },
    );
  }
  if (!upstream.ok) {
    return NextResponse.json(
      { error: { code: "upstream_error", message: "Service unavailable" } },
      { status: upstream.status },
    );
  }
  const parsed = listPublicBusinessListingsResponseSchema.safeParse(
    await upstream.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "upstream_invalid", message: "Service unavailable" } },
      { status: 502 },
    );
  }
  return NextResponse.json(parsed.data, {
    headers: { "cache-control": "private, no-store" },
  });
}
