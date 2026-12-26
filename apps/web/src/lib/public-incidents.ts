import { headers } from "next/headers";
import {
  publicIncidentPinsResponseSchema,
  publicIncidentTrackingResponseSchema,
  type PublicIncidentTracking,
} from "@civitas/contracts";
import { operationsUrl } from "./env.ts";
import { visiblePublicPins, type PublicPinView } from "./public-pins";

/**
 * Server read path for the sanitized public pin projection, mirroring the
 * BFF proxy: the tenant is resolved by the operations service from the
 * forwarded host, the payload is re-validated and re-filtered through the
 * same pin views the live map uses. Null on any failure so pages can tell
 * "unavailable" apart from "nothing published".
 */
export async function fetchPublicIncidentPins(): Promise<
  PublicPinView[] | null
> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${operationsUrl()}/public-incidents`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    const parsed = publicIncidentPinsResponseSchema.safeParse(
      await response.json(),
    );
    if (!parsed.success) return null;
    return visiblePublicPins(parsed.data.items);
  } catch {
    return null;
  }
}

export type PublicIncidentTrackingResult =
  | { status: "ok"; tracking: PublicIncidentTracking }
  | { status: "not_found" }
  | { status: "unavailable" };

function forwardedClientAddress(chain: string | null): string | null {
  const hops = (chain ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

/** Server-side possession-proof lookup with the same tenant/proxy identity as the BFF. */
export async function fetchPublicIncidentTracking(
  code: string,
): Promise<PublicIncidentTrackingResult> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const forwardedFor = forwardedClientAddress(
    requestHeaders.get("x-forwarded-for"),
  );
  try {
    const response = await fetch(
      `${operationsUrl()}/public/incidents/track?code=${encodeURIComponent(code)}`,
      {
        headers: {
          "x-forwarded-host": host,
          ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
        },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (response.status === 404) return { status: "not_found" };
    if (!response.ok) return { status: "unavailable" };
    const parsed = publicIncidentTrackingResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success
      ? { status: "ok", tracking: parsed.data }
      : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}
