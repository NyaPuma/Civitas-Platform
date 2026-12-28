import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";

const HOP_BY_HOP = new Set(["connection", "keep-alive", "transfer-encoding"]);

async function proxy(
  request: Request,
  path: string,
  options: { redirectStatus?: number; location?: string } = {},
): Promise<NextResponse> {
  const forwardedHost =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const headers: Record<string, string> = {
    "content-type": request.headers.get("content-type") ?? "application/json",
    "x-forwarded-host": forwardedHost,
    // Prefer the proxy's proto: behind TLS termination request.url is http,
    // which would strip Secure from the session cookies identity sets.
    "x-forwarded-proto":
      request.headers.get("x-forwarded-proto") ??
      new URL(request.url).protocol.replace(":", ""),
  };
  const origin = request.headers.get("origin");
  if (origin) headers.origin = origin;
  const cookie = request.headers.get("cookie");
  if (cookie) headers.cookie = cookie;

  let upstream: Response;
  try {
    upstream = await fetch(`${identityUrl()}${path}`, {
      method: request.method,
      headers,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.text(),
      cache: "no-store",
      redirect: "manual",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Identity service unavailable" } },
      { status: 503 },
    );
  }

  const response =
    options.redirectStatus !== undefined
      ? NextResponse.redirect(
          new URL(
            options.location ?? "/",
            `${headers["x-forwarded-proto"] ?? new URL(request.url).protocol.replace(":", "")}://${forwardedHost || new URL(request.url).host}`,
          ),
          options.redirectStatus,
        )
      : new NextResponse(await upstream.text(), {
          status: upstream.status,
          headers: {
            "content-type":
              upstream.headers.get("content-type") ?? "application/json",
          },
        });

  for (const [key, value] of upstream.headers) {
    if (HOP_BY_HOP.has(key) || key === "set-cookie" || key === "content-type" || key === "content-length") continue;
    response.headers.set(key, value);
  }
  for (const cookie of upstream.headers.getSetCookie()) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}

export function POST(request: Request): Promise<NextResponse> {
  return proxy(request, "/auth/login");
}
