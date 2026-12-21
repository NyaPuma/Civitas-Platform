import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { publicIncidentPinsResponseSchema } from "@civitas/contracts";
import { operationsUrl } from "@/lib/env";
import { visiblePublicPins } from "@/lib/public-pins";

/**
 * Unauthenticated proxy for the sanitized public pin projection. The tenant
 * is resolved by the operations service from the forwarded host (never from
 * a client-supplied id); the payload is re-validated and re-filtered here so
 * a resolved pin can never slip through the BFF.
 */
export async function GET(): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  let upstream: Response;
  try {
    upstream = await fetch(`${operationsUrl()}/public-incidents`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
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
  if (!upstream.ok) {
    return NextResponse.json(
      { error: { code: "upstream_error", message: "Service unavailable" } },
      { status: upstream.status },
    );
  }
  const parsed = publicIncidentPinsResponseSchema.safeParse(
    await upstream.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "upstream_invalid", message: "Service unavailable" } },
      { status: 502 },
    );
  }
  const views = visiblePublicPins(parsed.data.items);
  return NextResponse.json(
    {
      items: views.map((view) => ({
        reference: view.reference,
        type: view.type,
        severity: view.severity,
        status: view.status,
        geometry: { lon: view.lon, lat: view.lat },
        updatedAt: view.updatedAt,
      })),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
