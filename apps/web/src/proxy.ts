import { NextResponse, type NextRequest } from "next/server";
import { isSameOriginMutation } from "@/lib/origin-guard";

/**
 * The BFF turns the session cookie into a Bearer token for upstream services,
 * so upstream Origin checks never see the browser. Enforce same-origin here
 * for every mutating /api call instead (CSRF defense beyond SameSite=Lax).
 */
export function proxy(request: NextRequest): NextResponse | undefined {
  const allowed = isSameOriginMutation({
    method: request.method,
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
    secFetchSite: request.headers.get("sec-fetch-site"),
  });
  if (allowed) return undefined;
  return NextResponse.json(
    { error: { code: "forbidden_origin", message: "Cross-origin request rejected" } },
    { status: 403 },
  );
}

export const config = {
  matcher: ["/api/:path*"],
};
