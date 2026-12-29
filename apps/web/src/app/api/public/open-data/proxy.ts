import { NextResponse } from "next/server";
import { fetchPublicOpenDataResource } from "@/lib/open-data";

interface ContractSchema<T> {
  safeParse: (
    value: unknown,
  ) => { success: boolean; data?: T };
}

interface PublicProxyOptions<T> {
  path: string;
  query?: string;
  schema?: ContractSchema<T>;
  notFound?: boolean;
}

function errorResponse(
  status: number,
  code: "upstream_unavailable" | "upstream_error" | "upstream_invalid" | "not_found",
): NextResponse {
  return NextResponse.json(
    {
      error: {
        code,
        message:
          code === "not_found"
            ? "Not found"
            : code === "upstream_invalid"
              ? "Service unavailable"
              : "Service unavailable",
      },
    },
    { status },
  );
}

function rawHeaders(upstream: Response): HeadersInit {
  const headers = new Headers();
  for (const name of [
    "content-type",
    "content-disposition",
    "location",
    "retry-after",
    "cache-control",
  ]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("cache-control")) {
    headers.set("cache-control", "private, no-store");
  }
  return headers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keep queued export links on the same web proxy as the download request. */
function webPublicResourceUrl(value: string, request: Request): string {
  try {
    const requestUrl = new URL(request.url);
    const forwardedHost =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const base = forwardedHost
      ? `${requestUrl.protocol}//${forwardedHost}`
      : requestUrl;
    const url = new URL(value, base);
    if (!url.pathname.startsWith("/public/open-data/")) return value;
    return new URL(
      `/api${url.pathname}${url.search}${url.hash}`,
      base,
    ).toString();
  } catch {
    return value;
  }
}

/**
 * Thin anonymous proxy. Callers supply a fixed public upstream path and an
 * optional response contract; no authorization header is accepted or sent.
 */
export async function proxyPublicOpenData<T = never>(
  request: Request,
  options: PublicProxyOptions<T>,
): Promise<NextResponse> {
  const query =
    options.query ?? new URL(request.url).search.replace(/^\?/, "");
  const upstream = await fetchPublicOpenDataResource(
    options.path,
    query ? `?${query}` : "",
  );
  if (!upstream) return errorResponse(503, "upstream_unavailable");
  if (!upstream.ok) {
    return errorResponse(
      upstream.status,
      options.notFound && upstream.status === 404
        ? "not_found"
        : "upstream_error",
    );
  }
  if (options.schema) {
    const parsed = options.schema.safeParse(
      await upstream.json().catch(() => null),
    );
    if (!parsed.success || parsed.data === undefined) {
      return errorResponse(502, "upstream_invalid");
    }
    return NextResponse.json(parsed.data, {
      headers: { "cache-control": "private, no-store" },
    });
  }
  let body = await upstream.text();
  const contentType = upstream.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("json")) {
    try {
      const parsed: unknown = JSON.parse(body);
      if (
        upstream.status === 202 &&
        isRecord(parsed) &&
        typeof parsed.statusUrl === "string"
      ) {
        parsed.statusUrl = webPublicResourceUrl(parsed.statusUrl, request);
        body = JSON.stringify(parsed);
      }
    } catch {
      return errorResponse(502, "upstream_invalid");
    }
  }
  const headers = new Headers(rawHeaders(upstream));
  const location = headers.get("location");
  if (location) {
    headers.set("location", webPublicResourceUrl(location, request));
  }
  return new NextResponse(body, {
    status: upstream.status,
    headers,
  });
}
