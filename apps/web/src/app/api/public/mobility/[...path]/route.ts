import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { geospatialUrl, operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

const CODE_PATTERN = /^[A-Za-z0-9-]{1,40}$/;

/**
 * Anonymous proxy to the public mobility projections. Every reachable
 * upstream path is enumerated here; no staff credential is ever forwarded —
 * the tenant is resolved by each service from the trusted host header only.
 */
async function publicHost(): Promise<string> {
  const requestHeaders = await headers();
  return (
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? ""
  );
}

function invalid(): NextResponse {
  return NextResponse.json(
    { error: { code: "invalid_path", message: "Invalid path" } },
    { status: 400 },
  );
}

function notFound(): NextResponse {
  return NextResponse.json(
    { error: { code: "not_found", message: "Not found" } },
    { status: 404 },
  );
}

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<NextResponse> {
  const { path } = await context.params;
  if (path.some((segment) => segment === "." || segment === "..")) {
    return invalid();
  }
  const [first, second, third, fourth] = path;
  let target: string | null = null;

  if (path.length === 1 && first === "public-works") {
    target = `${operationsUrl()}/public/public-works`;
  } else if (path.length === 1 && first === "school-routes") {
    target = `${operationsUrl()}/public/school-routes`;
  } else if (path.length === 1 && first === "accessibility-barriers") {
    target = `${geospatialUrl()}/public/accessibility-barriers`;
  } else if (path.length === 2 && first === "gtfs" && second === "stops") {
    target = `${geospatialUrl()}/public/gtfs/stops`;
  } else if (path.length === 2 && first === "gtfs" && second === "realtime") {
    target = `${geospatialUrl()}/public/gtfs/realtime`;
  } else if (
    path.length === 2 &&
    first === "space-licences" &&
    second !== undefined
  ) {
    if (!CODE_PATTERN.test(second)) return invalid();
    target = `${operationsUrl()}/public/space-licences/${encodeURIComponent(second)}`;
  } else if (
    path.length === 4 &&
    first === "gtfs" &&
    second === "stops" &&
    third !== undefined &&
    fourth === "departures"
  ) {
    if (third.length < 1 || third.length > 120) return invalid();
    target = `${geospatialUrl()}/public/gtfs/stops/${encodeURIComponent(third)}/departures`;
  }

  if (!target) return notFound();
  const search = new URL(request.url).search;
  return upstreamJson(`${target}${search}`, {
    headers: { "x-forwarded-host": await publicHost() },
  });
}
