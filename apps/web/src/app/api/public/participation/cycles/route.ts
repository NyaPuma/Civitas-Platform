import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { listPublicBudgetCyclesResponseSchema } from "@civitas/contracts";
import { participationUrl } from "@/lib/env";

/**
 * Unauthenticated proxy for the public participation cycle list. The tenant is
 * resolved by the participation service from the forwarded host (never from a
 * client-supplied id); the payload is re-validated here so only the public
 * projection reaches the browser.
 */
export async function GET(): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  let upstream: Response;
  try {
    upstream = await fetch(`${participationUrl()}/public/participation/cycles`, {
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
  const parsed = listPublicBudgetCyclesResponseSchema.safeParse(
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
