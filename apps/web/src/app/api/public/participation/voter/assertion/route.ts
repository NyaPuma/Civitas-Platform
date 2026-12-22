import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { voterAssertionRequestSchema } from "@civitas/contracts";
import { participationUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

/**
 * Requests a single-use voting nonce for a verified assertion. The tenant is
 * resolved by the participation service from the forwarded host; the browser
 * never sends it. With no voter identity provider configured the upstream
 * answers 503 and no nonce is issued.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const parsed = voterAssertionRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid request" } },
      { status: 400 },
    );
  }
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  return upstreamJson(`${participationUrl()}/voter/assertion`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-host": host },
    body: JSON.stringify(parsed.data),
  });
}
