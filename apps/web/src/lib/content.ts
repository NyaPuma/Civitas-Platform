import { headers } from "next/headers";
import type {
  ListDocumentsResponse,
  ListEventsResponse,
  ListFaqsResponse,
  ListPublicDocumentsResponse,
  ListPublicEventsResponse,
  ListPublicFaqsResponse,
  ListPublicServiceStatusResponse,
  ListNoticesResponse,
  ListPublicNoticesResponse,
  ListPublicServiceDirectoryResponse,
  ListServiceDirectoryResponse,
  ListServiceStatusReportsResponse,
  NoticeCertificate,
  EditorialArticle,
  ListEditorialArticlesResponse,
  ListPublicEditorialArticlesResponse,
  PublicEditorialArticle,
  ListJobPostingsResponse,
  ListPublicJobPostingsResponse,
  Pagination,
  PublicJobPosting,
} from "@civitas/contracts";

/**
 * A failed upstream read is degraded, never an authoritative empty list:
 * callers surface `errors.serviceUnavailable` instead of "no data".
 */
export type Degraded<T> = T & { degraded?: boolean };

export type ListNoticeCertificatesResponse = {
  tenantName: string;
  items: NoticeCertificate[];
  pagination?: Pagination;
};
import { contentUrl, documentsUrl } from "./env.ts";

/**
 * Public read path: no credential. The tenant is resolved by the content
 * service from the forwarded host; only published public notices come back.
 */
export async function fetchPublicNotices(): Promise<Degraded<ListPublicNoticesResponse>> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/notices`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicNoticesResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchNotices(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<Degraded<ListNoticesResponse>> {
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
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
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
export async function fetchPublicEvents(filters?: {
  category?: string;
  parish?: string;
}): Promise<Degraded<ListPublicEventsResponse>> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  const qs = new URLSearchParams(
    Object.entries(filters ?? {}).filter(
      (entry): entry is [string, string] => Boolean(entry[1]),
    ),
  ).toString();
  try {
    const response = await fetch(`${contentUrl()}/public/events${qs ? `?${qs}` : ""}`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicEventsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchEvents(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<Degraded<ListEventsResponse>> {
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
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListEventsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchDocuments(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<Degraded<ListDocumentsResponse>> {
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
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListDocumentsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

/** Public read path: only documents published by the tenant. */
export async function fetchPublicDocuments(): Promise<Degraded<ListPublicDocumentsResponse>> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${documentsUrl()}/public/documents`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicDocumentsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

// ─── Editorial articles ──────────────────────────────────────────────────────

export async function fetchEditorialArticles(
  accessToken: string,
  params?: { limit?: number; offset?: number },
): Promise<Degraded<ListEditorialArticlesResponse>> {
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
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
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
export async function fetchPublicEditorialArticles(): Promise<Degraded<ListPublicEditorialArticlesResponse>> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/editorial/articles`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicEditorialArticlesResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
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
): Promise<Degraded<ListJobPostingsResponse>> {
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
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListJobPostingsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false } };
  }
}

export async function fetchPublicJobPostings(): Promise<Degraded<ListPublicJobPostingsResponse>> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${contentUrl()}/public/jobs`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicJobPostingsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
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

// ─── FAQ, service status, edict archive ──────────────────────────────────────

async function publicHost(): Promise<string> {
  const requestHeaders = await headers();
  return (
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? ""
  );
}

export async function fetchPublicFaqs(): Promise<Degraded<ListPublicFaqsResponse>> {
  try {
    const response = await fetch(`${contentUrl()}/public/faqs`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicFaqsResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchFaqs(
  accessToken: string,
): Promise<Degraded<ListFaqsResponse>> {
  try {
    const response = await fetch(`${contentUrl()}/faqs`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListFaqsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
  }
}

export async function fetchPublicServiceStatus(): Promise<
  Degraded<ListPublicServiceStatusResponse>
> {
  try {
    const response = await fetch(`${contentUrl()}/public/service-status`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicServiceStatusResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchServiceStatuses(
  accessToken: string,
): Promise<Degraded<ListServiceStatusReportsResponse>> {
  try {
    const response = await fetch(`${contentUrl()}/service-status`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListServiceStatusReportsResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
  }
}

export async function fetchPublicNoticeArchive(): Promise<
  Degraded<ListNoticeCertificatesResponse>
> {
  try {
    const response = await fetch(`${contentUrl()}/public/notices/archive`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListNoticeCertificatesResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchNoticeCertificate(
  id: string,
): Promise<NoticeCertificate | null> {
  try {
    const response = await fetch(
      `${contentUrl()}/public/notices/${id}/certificate`,
      {
        headers: { "x-forwarded-host": await publicHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as NoticeCertificate;
  } catch {
    return null;
  }
}

export async function fetchPublicServiceDirectory(): Promise<
  Degraded<ListPublicServiceDirectoryResponse>
> {
  try {
    const response = await fetch(`${contentUrl()}/public/service-directory`, {
      headers: { "x-forwarded-host": await publicHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { tenantName: "", items: [], degraded: true };
    return (await response.json()) as ListPublicServiceDirectoryResponse;
  } catch {
    return { tenantName: "", items: [], degraded: true };
  }
}

export async function fetchServiceDirectory(
  accessToken: string,
): Promise<Degraded<ListServiceDirectoryResponse>> {
  try {
    const response = await fetch(`${contentUrl()}/service-directory`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
    }
    return (await response.json()) as ListServiceDirectoryResponse;
  } catch {
    return { items: [], pagination: { total: 0, limit: 50, offset: 0, hasMore: false }, degraded: true };
  }
}
