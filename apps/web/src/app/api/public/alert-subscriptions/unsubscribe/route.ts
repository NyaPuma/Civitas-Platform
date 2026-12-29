import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { contentUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

export async function POST(request: Request): Promise<NextResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  return upstreamJson(`${contentUrl()}/public/alert-subscriptions/unsubscribe`, {
    method: "POST",
    headers: {
      "x-forwarded-host": host,
      "content-type": "application/json",
    },
    body: await request.text(),
  });
}
