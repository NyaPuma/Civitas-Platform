import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { documentsUrl } from "@/lib/env";
import { ACCESS_COOKIE } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

async function accessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}

function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: { code: "unauthorized", message: "Sign in required" } },
    { status: 401 },
  );
}

export async function GET(): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  return upstreamJson(`${documentsUrl()}/documents`, {
    headers: { authorization: `Bearer ${token}` },
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const token = await accessToken();
  if (!token) return unauthorized();
  const forwarded: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "content-type":
      request.headers.get("content-type") ?? "application/octet-stream",
  };
  for (const header of [
    "x-document-title",
    "x-document-category",
    "x-filename",
  ]) {
    const value = request.headers.get(header);
    if (value) forwarded[header] = value;
  }
  return upstreamJson(`${documentsUrl()}/documents`, {
    method: "POST",
    headers: forwarded,
    body: request.body,
    // Streaming a request body requires half-duplex in Node's fetch.
    ...({ duplex: "half" } as Record<string, unknown>),
  });
}
