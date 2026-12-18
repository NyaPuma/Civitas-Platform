import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TILE = /^\d{1,7}$/;

export async function GET(
  _request: Request,
  segment: { params: Promise<{ layerId: string; z: string; x: string; y: string }> },
): Promise<NextResponse> {
  const { layerId, z, x, y } = await segment.params;
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return new NextResponse(null, { status: 401 });
  }
  if (!UUID.test(layerId) || !TILE.test(z) || !TILE.test(x) || !TILE.test(y)) {
    return new NextResponse(null, { status: 400 });
  }
  let upstream: Response;
  try {
    upstream = await fetch(
      `${geospatialUrl()}/layers/${layerId}/tiles/${z}/${x}/${y}`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    return new NextResponse(null, { status: 503 });
  }
  if (!upstream.ok) {
    return new NextResponse(null, { status: upstream.status });
  }
  return new NextResponse(await upstream.arrayBuffer(), {
    status: 200,
    headers: {
      "content-type": "application/vnd.mapbox-vector-tile",
      "cache-control": "private, max-age=30",
    },
  });
}
