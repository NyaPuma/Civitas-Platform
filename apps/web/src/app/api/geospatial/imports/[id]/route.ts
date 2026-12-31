import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

// One dynamic segment serves both import operations, disambiguated by
// method: GET reads an import job status, POST uploads NDJSON to a layer.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const { id } = await params;
  return upstreamJson(`${geospatialUrl()}/imports/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

/** Buffered NDJSON proxy: the import wizard converts GeoJSON/CSV client-side. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const { id: layerId } = await params;
  let upstream: Response;
  try {
    upstream = await fetch(`${geospatialUrl()}/layers/${layerId}/imports`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/x-ndjson",
        "x-source-name": request.headers.get("x-source-name") ?? "upload.ndjson",
      },
      body: Buffer.from(await request.arrayBuffer()),
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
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
