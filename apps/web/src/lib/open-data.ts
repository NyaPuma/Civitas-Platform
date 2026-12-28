import { headers } from "next/headers";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  OPEN_DATA_PUBLICATION_STATES,
  listLayersResponseSchema,
  openDataDatasetListResponseSchema,
  openDataDatasetSchema,
  openDataPublicDatasetListResponseSchema,
  openDataPublicDatasetSchema,
  openDataPublicListQuerySchema,
  type Layer,
  type OpenDataDataset,
  type OpenDataDatasetListResponse,
  type OpenDataPublicDataset,
  type OpenDataPublicDatasetListResponse,
  type OpenDataPublicationState,
} from "@civitas/contracts";
import { geospatialUrl } from "./env.ts";
import type {
  OpenDataPublicListQueryInput,
  OpenDataResult,
  OpenDataStaffListQueryInput,
} from "./open-data-client.ts";

export const OPEN_DATA_SLUG_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
export const OPEN_DATA_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The host is taken from the request, never from a client-supplied tenant id. */
export async function openDataTrustedHost(): Promise<string> {
  const requestHeaders = await headers();
  return (
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    ""
  ).trim();
}

/**
 * Anonymous upstream read. The only tenant signal forwarded is the trusted
 * host; no access token or staff path is ever used here.
 */
export async function fetchPublicOpenDataResource(
  path: string,
  query = "",
): Promise<Response | null> {
  if (!path.startsWith("/") || path.includes("..")) return null;
  const host = await openDataTrustedHost();
  if (!host) return null;
  try {
    return await fetch(
      `${geospatialUrl()}/public/open-data${path}${query}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      },
    );
  } catch {
    return null;
  }
}

/** Authenticated upstream read/write. The token comes only from the session. */
export async function fetchStaffOpenDataResource(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<Response | null> {
  if (!path.startsWith("/") || path.includes("..")) return null;
  try {
    return await fetch(`${geospatialUrl()}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return null;
  }
}

function publicListQuery(query: OpenDataPublicListQueryInput) {
  const parsed = openDataPublicListQuerySchema.safeParse({
    q: query.q,
    category: query.category,
    keyword: query.keyword,
    limit: query.limit ?? OPEN_DATA_DEFAULT_LIST_LIMIT,
    offset: query.offset ?? 0,
  });
  if (!parsed.success) return null;
  const params = new URLSearchParams();
  if (parsed.data.q) params.set("q", parsed.data.q);
  if (parsed.data.category) params.set("category", parsed.data.category);
  if (parsed.data.keyword) params.set("keyword", parsed.data.keyword);
  params.set("limit", String(parsed.data.limit));
  params.set("offset", String(parsed.data.offset));
  return params;
}

export async function loadPublicOpenDataDatasets(
  query: OpenDataPublicListQueryInput = {},
): Promise<OpenDataResult<OpenDataPublicDatasetListResponse>> {
  const params = publicListQuery(query);
  if (!params) return { kind: "unavailable", status: 400 };
  const response = await fetchPublicOpenDataResource(
    "/datasets",
    `?${params.toString()}`,
  );
  if (!response) return { kind: "unavailable", status: 503 };
  if (!response.ok) {
    return { kind: "unavailable", status: response.status };
  }
  const parsed = openDataPublicDatasetListResponseSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "unavailable", status: 502 };
}

export async function loadPublicOpenDataDataset(
  slug: string,
): Promise<OpenDataResult<OpenDataPublicDataset>> {
  if (!OPEN_DATA_SLUG_PATTERN.test(slug) || slug.length > 80) {
    return { kind: "not_found" };
  }
  const response = await fetchPublicOpenDataResource(
    `/datasets/${encodeURIComponent(slug)}`,
  );
  if (!response) return { kind: "unavailable", status: 503 };
  if (response.status === 404) return { kind: "not_found" };
  if (!response.ok) {
    return { kind: "unavailable", status: response.status };
  }
  const parsed = openDataPublicDatasetSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "unavailable", status: 502 };
}

function staffListQuery(query: OpenDataStaffListQueryInput) {
  const limit = query.limit ?? OPEN_DATA_DEFAULT_LIST_LIMIT;
  const offset = query.offset ?? 0;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > OPEN_DATA_MAX_LIST_LIMIT ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    (query.q !== undefined && query.q.length > 200) ||
    (query.status !== undefined &&
      !OPEN_DATA_PUBLICATION_STATES.includes(query.status))
  ) {
    return null;
  }
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status) params.set("status", query.status);
  params.set("limit", String(limit));
  params.set("offset", String(offset));
  return params;
}

export async function loadStaffOpenDataDatasets(
  token: string,
  query: OpenDataStaffListQueryInput = {},
): Promise<OpenDataResult<OpenDataDatasetListResponse>> {
  const params = staffListQuery(query);
  if (!params) return { kind: "unavailable", status: 400 };
  const response = await fetchStaffOpenDataResource(
    token,
    `/open-data/datasets?${params.toString()}`,
  );
  if (!response) return { kind: "unavailable", status: 503 };
  if (!response.ok) {
    return {
      kind: response.status === 404 ? "not_found" : "unavailable",
      status: response.status,
    };
  }
  const parsed = openDataDatasetListResponseSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "unavailable", status: 502 };
}

export async function loadStaffOpenDataDataset(
  token: string,
  id: string,
): Promise<OpenDataResult<OpenDataDataset>> {
  if (!OPEN_DATA_UUID_PATTERN.test(id)) return { kind: "not_found" };
  const response = await fetchStaffOpenDataResource(
    token,
    `/open-data/datasets/${id}`,
  );
  if (!response) return { kind: "unavailable", status: 503 };
  if (response.status === 404) return { kind: "not_found" };
  if (!response.ok) {
    return { kind: "unavailable", status: response.status };
  }
  const parsed = openDataDatasetSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? { kind: "ok", data: parsed.data }
    : { kind: "unavailable", status: 502 };
}

export async function loadOpenDataLayers(
  token: string,
): Promise<OpenDataResult<Layer[]>> {
  const response = await fetchStaffOpenDataResource(token, "/layers");
  if (!response) return { kind: "unavailable", status: 503 };
  if (!response.ok) {
    return {
      kind: response.status === 404 ? "not_found" : "unavailable",
      status: response.status,
    };
  }
  const parsed = listLayersResponseSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success
    ? { kind: "ok", data: parsed.data.items }
    : { kind: "unavailable", status: 502 };
}

export type { OpenDataPublicationState };
