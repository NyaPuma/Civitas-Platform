import { NextResponse } from "next/server";
import { identityUrl } from "@/lib/env";

export async function POST(request: Request): Promise<NextResponse> {
  let upstream: Response;
  try {
    upstream = await fetch(`${identityUrl()}/auth/refresh`, {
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
    return NextResponse.json(
      { error: { code: "upstream_unavailable", message: "Identity service unavailable" } },
      { status: 503 },
    );
  }
  const response = new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
    },
  });
  for (const cookie of upstream.headers.getSetCookie()) {
    response.headers.append("set-cookie", cookie);
  }
  return response;
}
