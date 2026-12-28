import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { listEditorialArticleRevisionsResponseSchema } from "@civitas/contracts";
import { contentUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  segment: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await segment.params;
  const store = await cookies();
  const token = store.get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid article id" } },
      { status: 400 },
    );
  }
  let upstream: Response;
  try {
    upstream = await fetch(
      `${contentUrl()}/editorial/articles/${id}/revisions`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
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
  const parsed = listEditorialArticleRevisionsResponseSchema.safeParse(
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
