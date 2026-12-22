import { headers } from "next/headers";
import { publicIncidentPinsResponseSchema } from "@civitas/contracts";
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
