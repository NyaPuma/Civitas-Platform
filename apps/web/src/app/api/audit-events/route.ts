import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { listAuditEventsResponseSchema } from "@civitas/contracts";
import { workerUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";

export async function GET(request: Request): Promise<NextResponse> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { error: { code: "unauthorized", message: "Sign in required" } },
      { status: 401 },
    );
  }
  const search = new URL(request.url).search;
  let upstream: Response;
  try {
    upstream = await fetch(`${workerUrl()}/audit-events${search}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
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
  const parsed = listAuditEventsResponseSchema.safeParse(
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
