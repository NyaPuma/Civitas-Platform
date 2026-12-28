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
  const body = await upstream.text();
  const contentType = upstream.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("json")) {
    try {
      JSON.parse(body);
    } catch {
      return errorResponse(502, "upstream_invalid");
    }
  }
  return new NextResponse(body, {
    status: upstream.status,
    headers: rawHeaders(upstream),
  });
}
