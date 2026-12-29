import { describe, expect, it } from "vitest";
import {
  etagForBody,
  ifModifiedSinceMatches,
  ifNoneMatchMatches,
  normalizePublicQuery,
  openDataCacheKey,
  queryFingerprint,
} from "../../src/open-data-cache.ts";

describe("public response ETags", () => {
  it("builds a strong quoted ETag from the exact response body", () => {
    const etag = etagForBody('{"items":[]}');
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(etagForBody('{"items":[]}')).toBe(etag);
    expect(etagForBody('{"items":[1]}')).not.toBe(etag);
  });

  it("matches If-None-Match with exact, list, weak and wildcard tags", () => {
    const etag = etagForBody("body");
    expect(ifNoneMatchMatches(etag, etag)).toBe(true);
    expect(ifNoneMatchMatches(`"other", ${etag}`, etag)).toBe(true);
    expect(ifNoneMatchMatches(`W/${etag}`, etag)).toBe(true);
    expect(ifNoneMatchMatches("*", etag)).toBe(true);
    expect(ifNoneMatchMatches('"other"', etag)).toBe(false);
    expect(ifNoneMatchMatches(undefined, etag)).toBe(false);
  });

  it("matches If-Modified-Since at one-second precision", () => {
    const modified = "2026-02-01T10:00:00.000Z";
    expect(ifModifiedSinceMatches(modified, modified)).toBe(true);
    expect(
      ifModifiedSinceMatches("Mon, 02 Feb 2026 10:00:00 GMT", modified),
    ).toBe(true);
    expect(
      ifModifiedSinceMatches("Sun, 01 Feb 2026 09:59:59 GMT", modified),
    ).toBe(false);
    expect(ifModifiedSinceMatches("not-a-date", modified)).toBe(false);
    expect(ifModifiedSinceMatches(undefined, modified)).toBe(false);
    // Sub-second precision is truncated like HTTP dates.
    expect(
      ifModifiedSinceMatches("Mon, 02 Feb 2026 10:00:00 GMT", {
        toISOString: () => "2026-02-02T10:00:00.999Z",
        getTime: () => Date.parse("2026-02-02T10:00:00.999Z"),
      } as Date),
    ).toBe(true);
  });
});

describe("public cache keys", () => {
  it("normalizes queries independent of parameter order", () => {
    expect(normalizePublicQuery({ b: 2, a: 1 })).toBe(
      normalizePublicQuery({ a: 1, b: 2 }),
    );
    expect(normalizePublicQuery({ a: undefined, b: 2 })).toBe("b=2");
    expect(queryFingerprint({ q: "roads", limit: 50 })).toBe(
      queryFingerprint({ limit: 50, q: "roads" }),
    );
    expect(queryFingerprint({ q: "roads" })).not.toBe(
      queryFingerprint({ q: "road" }),
    );
  });

  it("qualifies keys by tenant, host, protocol, dataset identity and versions", () => {
    const base = {
      tenantId: "tenant-a",
      host: "alpha.test",
      protocol: "http",
      resource: "ogc:items",
      datasetSlug: "road-network",
      datasetVersion: 2,
      layerVersion: 3,
      query: { bbox: [-9.6, 41, -8.4, 41.3], limit: 50, offset: 0 },
    } as const;
    const key = openDataCacheKey(base);
    expect(key).toContain("tenant-a");
    expect(key).toContain("alpha.test");
    expect(key).toContain("http");
    expect(key).toContain("road-network");
    expect(key).not.toBe(
      openDataCacheKey({ ...base, tenantId: "tenant-b" }),
    );
    expect(key).not.toBe(openDataCacheKey({ ...base, host: "beta.test" }));
    // Protocol is part of the key: http and https bodies never share entries.
    expect(key).not.toBe(openDataCacheKey({ ...base, protocol: "https" }));
    expect(key).not.toBe(
      openDataCacheKey({ ...base, datasetVersion: 3 }),
    );
    expect(key).not.toBe(openDataCacheKey({ ...base, layerVersion: 4 }));
    expect(key).not.toBe(
      openDataCacheKey({ ...base, query: { limit: 50, offset: 10 } }),
    );
    expect(key).toBe(
      openDataCacheKey({
        ...base,
        query: { offset: 0, limit: 50, bbox: [-9.6, 41, -8.4, 41.3] },
      }),
    );
  });

  it("keeps keys bounded regardless of query size", () => {
    const key = openDataCacheKey({
      tenantId: "tenant-a",
      host: "alpha.test",
      protocol: "http",
      resource: "datasets",
      query: { q: "x".repeat(5000) },
    });
    expect(key.length).toBeLessThan(512);
  });
});
