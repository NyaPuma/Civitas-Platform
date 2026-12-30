import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  const { code } = await params;
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const contentType = request.headers.get("content-type") ?? "image/jpeg";
  const body = Buffer.from(await request.arrayBuffer());
  let upstream: Response;
  try {
    upstream = await fetch(
      `${operationsUrl()}/public/reports/${encodeURIComponent(code)}/photos`,
      {
        method: "POST",
        headers: {
          "x-forwarded-host": host,
          "content-type": contentType,
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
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
