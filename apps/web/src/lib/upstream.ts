import { NextResponse } from "next/server";

/** Thin JSON proxy to an internal service, preserving status and body. */
export async function upstreamJson(
  url: string,
  init: RequestInit,
): Promise<NextResponse> {
  let upstream: Response;
  try {
    upstream = await fetch(url, { ...init, cache: "no-store" });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "upstream_unavailable",
          message: "Service unavailable",
        },
      },
      { status: 503 },
    );
  }
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      ...(upstream.headers.get("retry-after")
        ? { "retry-after": upstream.headers.get("retry-after")! }
        : {}),
    },
  });
}
