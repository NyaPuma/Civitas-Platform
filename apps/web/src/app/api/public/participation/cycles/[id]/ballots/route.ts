import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { castBallotRequestSchema } from "@civitas/contracts";
import { participationUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Casts one approval ballot with a single-use nonce. Host-resolved tenant,
 * validated payload, and no voter identity ever leaves the browser: the nonce
 * is the only proof and it is consumed by the participation service.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json(
      { error: { code: "not_found", message: "Budget cycle not found" } },
      { status: 404 },
    );
  }
  const parsed = castBallotRequestSchema.safeParse(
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
  return upstreamJson(
    `${participationUrl()}/cycles/${encodeURIComponent(id)}/ballots`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-host": host,
      },
      body: JSON.stringify(parsed.data),
    },
  );
}
