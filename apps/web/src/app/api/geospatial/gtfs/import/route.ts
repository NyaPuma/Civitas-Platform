import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

/**
 * Buffered GTFS ZIP proxy to the geospatial service (POST /gtfs/import).
 * The service enforces the `layers:import` permission and the 52 MB body
 * limit; this route only forwards the raw archive with the session token.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const contentType = request.headers.get("content-type") ?? "application/zip";
  let upstream: Response;
  try {
    upstream = await fetch(`${geospatialUrl()}/gtfs/import`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": contentType,
      },
      body: Buffer.from(await request.arrayBuffer()),
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Service unavailable" } },
      { status: 503 },
    );
  }
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
    },
  });
}
