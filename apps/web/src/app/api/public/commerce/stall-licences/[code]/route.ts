import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const { code } = await params;
  return upstreamJson(
    `${operationsUrl()}/public/commerce/stall-licences/${encodeURIComponent(code)}`,
    { headers: { "x-forwarded-host": host } },
  );
}
