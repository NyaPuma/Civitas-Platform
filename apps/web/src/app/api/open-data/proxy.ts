import { NextResponse } from "next/server";
import { fetchStaffOpenDataResource } from "@/lib/open-data";
import { getAccessToken, getSession } from "@/lib/session";

export type OpenDataStaffPermission = "layers:read" | "layers:write";

interface ContractSchema<T> {
  safeParse: (
    value: unknown,
  ) => { success: boolean; data?: T };
}

interface StaffProxyOptions<T> {
  path: string;
  permission: OpenDataStaffPermission;
  method?: string;
  body?: unknown;
  query?: string;
  schema?: ContractSchema<T>;
}

function staffError(
  status: number,
  code: "unauthorized" | "forbidden" | "not_found" | "conflict" | "upstream_error" | "upstream_unavailable" | "upstream_invalid",
  message: string,
): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function requireOpenDataStaff(
  permission: OpenDataStaffPermission,
): Promise<{ token: string } | { response: NextResponse }> {
  const [session, token] = await Promise.all([getSession(), getAccessToken()]);
  if (!session || !token) {
    return {
      response: staffError(401, "unauthorized", "Sign in required"),
    };
  }
  if (!session.permissions.includes(permission)) {
    return {
      response: staffError(
        403,
        "forbidden",
        "You do not have permission to access open data datasets",
      ),
    };
  }
  return { token };
}

/** Authenticated, contract-validating proxy for the staff open-data API. */
export async function proxyStaffOpenData<T = never>(
  request: Request,
  options: StaffProxyOptions<T>,
): Promise<NextResponse> {
  const access = await requireOpenDataStaff(options.permission);
  if ("response" in access) return access.response;
  const query =
    options.query ?? new URL(request.url).search.replace(/^\?/, "");
  const upstream = await fetchStaffOpenDataResource(
    access.token,
    `${options.path}${query ? `?${query}` : ""}`,
    {
      method: options.method ?? request.method,
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    },
  );
  if (!upstream) return staffError(503, "upstream_unavailable", "Service unavailable");
  if (!upstream.ok) {
    const code =
      upstream.status === 401
        ? "unauthorized"
        : upstream.status === 403
          ? "forbidden"
          : upstream.status === 404
            ? "not_found"
            : upstream.status === 409
              ? "conflict"
              : "upstream_error";
    const message =
      upstream.status === 409
        ? "The dataset was modified or the action is not allowed"
        : upstream.status === 404
          ? "Dataset not found"
          : upstream.status === 403
            ? "You do not have permission to access open data datasets"
            : "Service unavailable";
    return staffError(upstream.status, code, message);
  }
  if (!options.schema) {
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { "cache-control": "private, no-store" },
    });
  }
  const parsed = options.schema.safeParse(
    await upstream.json().catch(() => null),
  );
  if (!parsed.success || parsed.data === undefined) {
    return staffError(502, "upstream_invalid", "Service unavailable");
  }
  return NextResponse.json(parsed.data, {
    status: upstream.status,
    headers: { "cache-control": "private, no-store" },
  });
}
