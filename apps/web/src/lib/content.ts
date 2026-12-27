import { headers } from "next/headers";
import type {
  ListDocumentsResponse,
  ListEventsResponse,
  ListPublicDocumentsResponse,
  ListPublicEventsResponse,
  ListNoticesResponse,
  ListPublicNoticesResponse,
  EditorialArticle,
  ListEditorialArticlesResponse,
  ListPublicEditorialArticlesResponse,
  PublicEditorialArticle,
  JobPosting,
  ListJobPostingsResponse,
  ListPublicJobPostingsResponse,
  PublicJobPosting,
} from "@civitas/contracts";
import { contentUrl, documentsUrl } from "./env.ts";

/**
 * Public read path: no credential. The tenant is resolved by the content
 * service from the forwarded host; only published public notices come back.
 */
export async function fetchPublicNotices(): Promise<ListPublicNoticesResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/notices`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicNoticesResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

export async function fetchNotices(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListNoticesResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${contentUrl()}/notices${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListNoticesResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

/**
 * Public read path: no credential. The tenant is resolved by the content
 * service from the forwarded host; only published, not-yet-ended events
 * come back (drafts never, expired events gone).
 */
export async function fetchPublicEvents(): Promise<ListPublicEventsResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/events`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicEventsResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

export async function fetchEvents(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListEventsResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${contentUrl()}/events${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListEventsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchDocuments(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListDocumentsResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${documentsUrl()}/documents${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListDocumentsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

/** Public read path: only documents published by the tenant. */
export async function fetchPublicDocuments(): Promise<ListPublicDocumentsResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${documentsUrl()}/public/documents`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicDocumentsResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

// ─── Editorial articles ──────────────────────────────────────────────────────

export async function fetchEditorialArticles(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListEditorialArticlesResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${contentUrl()}/editorial/articles${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListEditorialArticlesResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchEditorialArticle(
  accessToken: string,
  id: string,
): Promise<EditorialArticle | null> {
  try {
    const response = await fetch(`${contentUrl()}/editorial/articles/${id}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as EditorialArticle;
  } catch {
    return null;
  }
}

/** Public read path: only approved, due editorial articles. */
export async function fetchPublicEditorialArticles(): Promise<ListPublicEditorialArticlesResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/editorial/articles`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicEditorialArticlesResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

export async function fetchPublicEditorialArticle(
  id: string,
): Promise<PublicEditorialArticle | null> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(
      `${contentUrl()}/public/editorial/articles/${id}`,
      {
        headers: { "x-forwarded-host": host },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as PublicEditorialArticle;
  } catch {
    return null;
  }
}

// ─── Job postings ────────────────────────────────────────────────────────────

export async function fetchJobPostings(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<ListJobPostingsResponse> {
  const qs = params
    ? `?limit=${params.limit ?? 50}&offset=${params.offset ?? 0}`
    : "";
  try {
    const response = await fetch(`${contentUrl()}/jobs${qs}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
    }
    return (await response.json()) as ListJobPostingsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchPublicJobPostings(): Promise<ListPublicJobPostingsResponse> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/jobs`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicJobPostingsResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

export async function fetchPublicJobPosting(
  id: string,
): Promise<PublicJobPosting | null> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/jobs/${id}`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicJobPosting;
  } catch {
    return null;
  }
}
