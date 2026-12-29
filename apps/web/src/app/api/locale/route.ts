import { NextResponse } from "next/server";
import { localeSchema } from "@civitas/contracts";
import { identityUrl } from "@/lib/env";
import { LOCALE_COOKIE } from "@/lib/locale";
import { getAccessToken } from "@/lib/session";
import { upstreamJson } from "@/lib/upstream";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

function setLocaleCookie(
  response: NextResponse,
  locale: string,
  secure: boolean,
): NextResponse {
  response.cookies.set(LOCALE_COOKIE, locale, {
    maxAge: ONE_YEAR_SECONDS,
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure,
  });
  return response;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const localeValue = (body as { locale?: unknown } | null)?.locale;
  const parsed = localeSchema.safeParse(localeValue);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_locale", message: "Unsupported locale" } },
      { status: 400 },
    );
  }
  const locale = parsed.data;
  // Behind a TLS-terminating proxy request.url is http; trust the forwarded
  // proto (same pattern as the voter login redirect) so Secure is kept.
  const secure =
    (request.headers.get("x-forwarded-proto") ??
      new URL(request.url).protocol.replace(":", "")) === "https";

  const token = await getAccessToken();
  if (!token) {
    return setLocaleCookie(NextResponse.json({ locale }), locale, secure);
  }
  const upstream = await upstreamJson(`${identityUrl()}/auth/locale`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ locale }),
  });
  return setLocaleCookie(upstream, locale, secure);
}
