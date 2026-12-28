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
        "x-forwarded-host": request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "",
        "x-forwarded-proto":
          request.headers.get("x-forwarded-proto") ??
          new URL(request.url).protocol.replace(":", ""),
      },
      cache: "no-store",
    });
  } catch {
    upstream = null;
  }
  // request.url drops the tenant host behind the proxy (it resolves to the
  // bare server host), which would bounce sign-out onto the wrong tenant.
  // Rebuild from the forwarded host/proto, like the voter login redirect.
  const proto =
    request.headers.get("x-forwarded-proto") ??
    new URL(request.url).protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    new URL(request.url).host;
  const response = NextResponse.redirect(new URL("/login", `${proto}://${host}`), 303);
  if (upstream) {
    for (const cookie of upstream.headers.getSetCookie()) {
      response.headers.append("set-cookie", cookie);
    }
  }
  return response;
}
