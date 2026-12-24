import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  createPublicProposalRequestSchema,
  listPublicProposalsResponseSchema,
} from "@civitas/contracts";
import { participationUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

/**
 * Rate-limit identity to forward. The web server is the only trusted proxy:
 * of an incoming X-Forwarded-For chain only the rightmost hop is the address
 * that proxy actually saw, so the client-supplied prefix is dropped instead
 * of being passed on as identity.
 */
function forwardedClientAddress(chain: string | null): string | null {
  const hops = (chain ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

async function forwardedHost(): Promise<string> {
  const requestHeaders = await headers();
  return requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
}

/**
 * Unauthenticated proxy for published proposals. Host-resolved tenant, and
 * the payload is re-validated so a draft or an internal field cannot pass.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const cycleId = new URL(request.url).searchParams.get("cycleId");
  const query = cycleId ? `?cycleId=${encodeURIComponent(cycleId)}` : "";
  let upstream: Response;
  try {
    upstream = await fetch(`${participationUrl()}/public/proposals${query}`, {
      headers: { "x-forwarded-host": await forwardedHost() },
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
  const parsed = listPublicProposalsResponseSchema.safeParse(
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

/**
 * Anonymous proposal submission. The tenant is resolved by the participation
 * service from the forwarded host, never from the browser, and the payload is
 * validated here before it is forwarded.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const parsed = createPublicProposalRequestSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_request", message: "Invalid request" } },
      { status: 400 },
    );
  }
  const requestHeaders = await headers();
  const forwardedFor = forwardedClientAddress(
    requestHeaders.get("x-forwarded-for"),
  );
  return upstreamJson(`${participationUrl()}/public/proposals`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-host": await forwardedHost(),
      ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
    },
    body: JSON.stringify(parsed.data),
  });
}
