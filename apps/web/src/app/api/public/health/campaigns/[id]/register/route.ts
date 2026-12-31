import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const { id } = await params;
  return upstreamJson(
    `${operationsUrl()}/public/health/campaigns/${encodeURIComponent(id)}/register`,
    {
      method: "POST",
      headers: {
        "x-forwarded-host": host,
        "content-type": "application/json",
      },
      body: await request.text(),
    },
  );
}
