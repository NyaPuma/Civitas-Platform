import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { contentUrl } from "@/lib/env";

export async function GET(request: Request): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const search = new URL(request.url).search;
  let upstream: Response;
  try {
    upstream = await fetch(`${contentUrl()}/public/events.ics${search}`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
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
  return new NextResponse(await upstream.text(), {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
