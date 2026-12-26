import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { publicEditorialArticleSchema } from "@civitas/contracts";
import { contentUrl } from "@/lib/env";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Unauthenticated proxy for a single public editorial article. The tenant is
 * resolved by the content service from the forwarded host; the payload is
 * re-validated so only the public projection reaches the browser.
 */
export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid article id" } },
      { status: 400 },
    );
  }
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  let upstream: Response;
  try {
    upstream = await fetch(
      `${contentUrl()}/public/editorial/articles/${id}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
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
  const parsed = publicEditorialArticleSchema.safeParse(
    await upstream.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "upstream_invalid", message: "Service unavailable" } },
      { status: 502 },
    );
  }
  return NextResponse.json(parsed.data, {
    headers: { "cache-control": "private, no-store" },
  });
}
