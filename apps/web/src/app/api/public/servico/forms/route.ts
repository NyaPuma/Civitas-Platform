import { headers } from "next/headers";
import type { NextResponse } from "next/server";
import { operationsUrl } from "@/lib/env";
import { upstreamJson } from "@/lib/upstream";

async function host(): Promise<string> {
  const requestHeaders = await headers();
  return requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
}

export async function GET(): Promise<NextResponse> {
  return upstreamJson(`${operationsUrl()}/public/servico/forms`, {
    headers: { "x-forwarded-host": await host() },
  });
}
