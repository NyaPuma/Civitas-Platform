import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";

/** GPX download passthrough (keeps the upstream content disposition). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const { id } = await params;
  try {
    const upstream = await fetch(
      `${operationsUrl()}/public/tourism/routes/${encodeURIComponent(id)}/gpx`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type":
          upstream.headers.get("content-type") ?? "application/gpx+xml",
        ...(upstream.headers.get("content-disposition")
          ? {
              "content-disposition":
                upstream.headers.get("content-disposition") as string,
            }
          : {}),
      },
    });
  } catch {
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Service unavailable" } },
      { status: 503 },
    );
  }
}
