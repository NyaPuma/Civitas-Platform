import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

/** Buffered NDJSON proxy: the import wizard converts GeoJSON/CSV client-side. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ layerId: string }> },
): Promise<NextResponse> {
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const { layerId } = await params;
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
