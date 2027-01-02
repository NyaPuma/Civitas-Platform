import { headers } from "next/headers";
import type {
  Layer,
  ListLayersResponse,
  ListPublicRisksResponse,
  ListPublicSupportPointsResponse,
  ListRisksResponse,
  ListSupportPointsResponse,
  ListTerritorialAssessmentsResponse,
  TerritorialAssessmentSummary,
  ListBusinessListingsResponse,
  ListPublicBusinessListingsResponse,
  PublicBusinessListing,
  BusinessCategory,
  CoverageResponse,
  LandParcel,
  ListLandParcelsResponse,
  ListPublicToponymsResponse,
  ListToponymsResponse,
  TerritorialAssessment,
  Toponym,
  ListGtfsStopsResponse,
  ListPublicBarriersResponse,
} from "@civitas/contracts";
import { geospatialUrl } from "./env.ts";

export async function fetchLayers(accessToken: string): Promise<Layer[]> {
  try {
    const response = await fetch(`${geospatialUrl()}/layers`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as ListLayersResponse).items;
  } catch {
    return [];
  }
}

/**
 * Public read path: no credential. The tenant is resolved by the geospatial
 * service from the forwarded host; only active points are returned.
 */
export async function fetchPublicSupportPoints(): Promise<
  ListPublicSupportPointsResponse & { degraded?: boolean }
> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${geospatialUrl()}/public/support-points`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicSupportPointsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchSupportPoints(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListSupportPointsResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${geospatialUrl()}/support-points${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListSupportPointsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchPublicRisks(): Promise<
  ListPublicRisksResponse & { degraded?: boolean }
> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${geospatialUrl()}/public/risks`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicRisksResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchTerritorialAssessments(
  accessToken: string,
): Promise<TerritorialAssessmentSummary[]> {
  try {
    const response = await fetch(`${geospatialUrl()}/territorial-assessments`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as ListTerritorialAssessmentsResponse).items;
  } catch {
    return [];
  }
}

export async function fetchRisks(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListRisksResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${geospatialUrl()}/risks${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListRisksResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

// ─── Business directory ──────────────────────────────────────────────────────

export async function fetchBusinessListings(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListBusinessListingsResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${geospatialUrl()}/business-listings${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListBusinessListingsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export interface PublicListingQuery {
  q?: string;
  category?: BusinessCategory;
  parish?: string;
}

export async function fetchPublicBusinessListings(
  query: PublicListingQuery = {},
): Promise<ListPublicBusinessListingsResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.parish) params.set("parish", query.parish);
  const qs = params.toString();
  try {
    const response = await fetch(
      `${geospatialUrl()}/public/business-listings${qs ? `?${qs}` : ""}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicBusinessListingsResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

export async function fetchPublicBusinessListing(
  id: string,
): Promise<PublicBusinessListing | null> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(
      `${geospatialUrl()}/public/business-listings/${id}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as PublicBusinessListing;
  } catch {
    return null;
  }
}

export type DegradedGeoList<T> = { items: T[]; degraded: boolean };

async function geoPublicHost(): Promise<string> {
  const requestHeaders = await headers();
  return (
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? ""
  );
}

export async function fetchPublicToponyms(
  query?: string,
): Promise<ListPublicToponymsResponse & { degraded?: boolean }> {
  const qs = query ? `?q=${encodeURIComponent(query)}&limit=100` : "?limit=100";
  try {
    const response = await fetch(`${geospatialUrl()}/public/toponyms${qs}`, {
      headers: { "x-forwarded-host": await geoPublicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicToponymsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchPublicGtfsStops(
  query?: string,
): Promise<ListGtfsStopsResponse & { degraded?: boolean }> {
  const params = new URLSearchParams({ limit: "100" });
  if (query) params.set("q", query);
  try {
    const response = await fetch(`${geospatialUrl()}/public/gtfs/stops?${params}`, {
      headers: { "x-forwarded-host": await geoPublicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListGtfsStopsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchPublicBarriers(): Promise<
  ListPublicBarriersResponse & { degraded?: boolean }
> {
  try {
    const response = await fetch(
      `${geospatialUrl()}/public/accessibility-barriers?limit=100`,
      {
        headers: { "x-forwarded-host": await geoPublicHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicBarriersResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchToponyms(
  accessToken: string,
): Promise<DegradedGeoList<Toponym>> {
  try {
    const response = await fetch(`${geospatialUrl()}/toponyms?limit=100`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    return { items: ((await response.json()) as ListToponymsResponse).items, degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

export async function fetchLandParcels(
  accessToken: string,
): Promise<DegradedGeoList<LandParcel>> {
  try {
    const response = await fetch(`${geospatialUrl()}/land-parcels?limit=100`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { items: [], degraded: true };
    return { items: ((await response.json()) as ListLandParcelsResponse).items, degraded: false };
  } catch {
    return { items: [], degraded: true };
  }
}

export async function fetchTerritorialAssessment(
  accessToken: string,
  id: string,
): Promise<TerritorialAssessment | null> {
  try {
    const response = await fetch(
      `${geospatialUrl()}/territorial-assessments/${id}`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as TerritorialAssessment;
  } catch {
    return null;
  }
}

export async function fetchPublicCoverage(point: {
  lon: number;
  lat: number;
}): Promise<CoverageResponse | null> {
  try {
    const response = await fetch(
      `${geospatialUrl()}/public/coverage?lon=${point.lon}&lat=${point.lat}`,
      {
        headers: { "x-forwarded-host": await geoPublicHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as CoverageResponse;
  } catch {
    return null;
  }
}
