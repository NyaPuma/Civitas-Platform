import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";

export async function POST(request: Request): Promise<NextResponse> {
  let upstream: Response | null = null;
  try {
    upstream = await fetch(`${identityUrl()}/auth/logout`, {
      method: "POST",
      headers: {
        cookie: request.headers.get("cookie") ?? "",
        origin: request.headers.get("origin") ?? "",
      },
      cache: "no-store",
    });
  } catch {
    upstream = null;
  }
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  if (upstream) {
    for (const cookie of upstream.headers.getSetCookie()) {
      response.headers.append("set-cookie", cookie);
    }
  }
  return response;
}
