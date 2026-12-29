import { createHash } from "node:crypto";
import type { RedisClient } from "@civitas/service-kit";

/** Bounded HTTP cache lifetime for anonymous public catalogue responses. */
export const OPEN_DATA_PUBLIC_CACHE_TTL_SECONDS = 60;

/** Maximum accepted length of a cache key, enforced by construction. */
const MAX_CACHE_KEY_LENGTH = 512;

export interface OpenDataCacheEntry {
  contentType: string;
  /** Exact serialized response body; the ETag is derived from these bytes. */
  body: string;
  /** ISO timestamp used for the Last-Modified header, when known. */
  lastModified: string | null;
}

/**
 * Normalizes a query object for cache-keying: undefined values are dropped,
 * keys are sorted and values stringified, so parameter order never matters.
 */
export function normalizePublicQuery(
  query: Record<string, unknown>,
): string {
  return Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .map(
      ([key, value]) =>
        [
          key,
          typeof value === "object" && value !== null
            ? JSON.stringify(value)
            : String(value),
        ] as const,
    )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

/** Short stable fingerprint of a normalized query. */
export function queryFingerprint(query: Record<string, unknown>): string {
  return createHash("sha256")
    .update(normalizePublicQuery(query), "utf8")
    .digest("hex")
    .slice(0, 16);
}

export interface OpenDataCacheKeyInput {
  /** Resolved tenant id: guarantees no cross-tenant cache hits. */
  tenantId: string;
  /** Normalized request host: responses embed host-based links. */
  host: string;
  /**
   * Request protocol used to build response links (http/https). Part of the
   * key so protocol-specific bodies never share cache entries.
   */
  protocol: string;
  resource: string;
  datasetSlug?: string;
  /** Dataset version: changes on publish, update and withdraw. */
  datasetVersion?: number | string;
  /** Layer version: changes on every completed layer import. */
  layerVersion?: number | string;
  query?: Record<string, unknown>;
}

/**
 * Tenant-qualified cache key. Entries are versioned rather than deleted:
 * publish, update, withdraw and completed imports all bump a version component,
 * so stale entries become unreachable and expire after the bounded TTL.
 */
export function openDataCacheKey(input: OpenDataCacheKeyInput): string {
  const key = [
    "odc:http:v1",
    input.tenantId,
    input.host,
    input.protocol,
    input.resource,
    input.datasetSlug ?? "-",
    input.datasetVersion ?? "-",
    input.layerVersion ?? "-",
    input.query ? queryFingerprint(input.query) : "-",
  ].join(":");
  if (key.length > MAX_CACHE_KEY_LENGTH) {
    throw new Error("Open data cache key exceeds the bounded length");
  }
  return key;
}

/** Strong ETag derived from the exact response body bytes. */
export function etagForBody(body: string): string {
  return `"${createHash("sha256").update(body, "utf8").digest("hex")}"`;
}

function firstHeaderValue(
  header: string | string[] | undefined,
): string | undefined {
  return Array.isArray(header) ? header[0] : header;
}

/** Weak comparison, as required for If-None-Match on GET requests. */
export function ifNoneMatchMatches(
  header: string | string[] | undefined,
  etag: string,
): boolean {
  const value = Array.isArray(header) ? header.join(",") : header;
  if (!value) return false;
  return value
    .split(",")
    .map((tag) => tag.trim())
    .some((tag) => tag === "*" || tag === etag || tag === `W/${etag}`);
}

/**
 * If-Modified-Since comparison at one-second precision, matching HTTP date
 * semantics. Invalid or missing headers never match.
 */
export function ifModifiedSinceMatches(
  header: string | string[] | undefined,
  lastModified: string | Date,
): boolean {
  const value = firstHeaderValue(header);
  if (!value) return false;
  const since = Date.parse(value);
  if (Number.isNaN(since)) return false;
  const modified =
    typeof lastModified === "string"
      ? Date.parse(lastModified)
      : lastModified.getTime();
  if (Number.isNaN(modified)) return false;
  return Math.floor(modified / 1000) <= Math.floor(since / 1000);
}

/**
 * Bounded Redis response cache for public catalogue representations.
 * Cache failures always degrade to the database path: caching is an
 * optimisation, never an availability requirement. Keys are tenant- and
 * host-qualified by the caller (see openDataCacheKey).
 */
export class OpenDataPublicCache {
  constructor(
    private readonly redis: RedisClient | null,
    private readonly ttlSeconds: number = OPEN_DATA_PUBLIC_CACHE_TTL_SECONDS,
  ) {}

  async get(key: string): Promise<OpenDataCacheEntry | null> {
    if (!this.redis) return null;
    try {
      const raw = await this.redis.get(key);
      if (raw === null) return null;
      const parsed = JSON.parse(raw) as Partial<OpenDataCacheEntry>;
      if (
        typeof parsed.contentType !== "string" ||
        typeof parsed.body !== "string" ||
        (parsed.lastModified !== null &&
          typeof parsed.lastModified !== "string")
      ) {
        return null;
      }
      return {
        contentType: parsed.contentType,
        body: parsed.body,
        lastModified: parsed.lastModified ?? null,
      };
    } catch {
      // Cache failures degrade to the database path.
      return null;
    }
  }

  async set(key: string, entry: OpenDataCacheEntry): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.set(key, JSON.stringify(entry), { EX: this.ttlSeconds });
    } catch {
      // Ignore cache write failures.
    }
  }
}
