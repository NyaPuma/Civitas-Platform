import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BBOX = /^-?\d{1,3}(\.\d+)?(,-?\d{1,3}(\.\d+)?){3}$/;

export async function GET(request: Request): Promise<NextResponse> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const params = new URL(request.url).searchParams;
  const layerId = params.get("layerId") ?? "";
  const bbox = params.get("bbox") ?? "";
  const zoom = params.get("zoom") ?? "12";
  const limit = params.get("limit") ?? "500";
  if (!UUID.test(layerId) || !BBOX.test(bbox) || !/^\d{1,2}$/.test(zoom)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid viewport parameters" } },
      { status: 400 },
    );
  }
  const query = new URLSearchParams({ bbox, zoom, limit });
  return upstreamJson(
    `${geospatialUrl()}/layers/${layerId}/features?${query.toString()}`,
    { headers: { authorization: `Bearer ${token}` } },
  );
}
