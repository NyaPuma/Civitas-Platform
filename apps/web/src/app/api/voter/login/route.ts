import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { participationUrl } from "@/lib/env";
import { buildVoterLoginUrl, validCycleId } from "@/lib/voter-login";

/**
 * Citizen sign-in entry point: redirects the browser to the participation
 * service login on the tenant host, preserving the tenant Host so the
 * service resolves the same tenant it served the cycle page from. The
 * service stays the authority on `returnTo` validation; a missing or
 * non-uuid cycleId never leaves this route.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const cycleId = validCycleId(
    new URL(request.url).searchParams.get("cycleId"),
  );
  if (!cycleId) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid request" } },
      { status: 400 },
    );
  }
  const requestHeaders = await headers();
  const tenantHost =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    new URL(request.url).host;
  const tenantProtocol =
    requestHeaders.get("x-forwarded-proto") ??
    new URL(request.url).protocol;
  return NextResponse.redirect(
    buildVoterLoginUrl({
      participationBase: participationUrl(),
      tenantHost,
      tenantProtocol,
      cycleId,
    }),
    302,
  );
}
