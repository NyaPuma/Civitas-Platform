import { createHash } from "node:crypto";
import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import { ZodError, z } from "zod";
import type { Pool } from "@civitas/db";
import {
  openDataDistributionFormatSchema,
  openDataPublicExportStatusResponseSchema,
  openDataPublicItemsQuerySchema,
  openDataPublicListQuerySchema,
  type OpenDataDistributionFormat,
  type OpenDataPublicDataset,
} from "@civitas/contracts";
import {
  AppError,
  NotFoundError,
  RateLimitError,
  type QuotaBackend,
} from "@civitas/service-kit";
import { requestHost, type HostTenant, type TenantResolver } from "@civitas/tenancy";
import {
  buildOgcItemsPage,
  getPublicCatalogStamp,
  getPublicCollectionFeature,
  getPublicDatasetSource,
  listCappedPublicOpenDataDatasets,
  listPublicCollectionItems,
  listPublicOpenDataDatasets,
  type OgcLink,
  type PublicDatasetSource,
} from "../open-data-features.ts";
import {
  OPEN_DATA_EXPORT_MAX_BYTES,
  OPEN_DATA_EXPORT_MAX_FEATURES,
  OPEN_DATA_EXPORT_SIGNED_URL_TTL_SECONDS,
  getPublicOpenDataExportStatus,
  queuePublicOpenDataExport,
  readBoundedPublicOpenDataExport,
  toPublicOpenDataExport,
  type PublicOpenDataExportStatusOptions,
} from "../open-data-export.ts";
import { buildDcatCatalog, buildDcatDataset } from "../open-data-dcat.ts";
import {
  etagForBody,
  ifModifiedSinceMatches,
  ifNoneMatchMatches,
  openDataCacheKey,
  type OpenDataPublicCache,
} from "../open-data-cache.ts";

/**
 * Generic 503 for database/Redis/service failures on public catalogue routes.
 * Failures are never converted into an empty official catalogue.
 */
export class PublicCatalogueUnavailableError extends AppError {
  constructor(
    message = "The public open data catalogue is temporarily unavailable",
  ) {
    super("service_unavailable", 503, message);
  }
}

/**
 * Only the conformance classes implemented by these Core-shaped resources are
 * declared, with the exact URIs from the official references:
 * - OGC API - Features Part 1 (17-069r3) denotes its normative provisions with
 *   http://www.opengis.net/spec/ogcapi-features-1/1.0 (http scheme), so the
 *   Core conformance class uses the http scheme.
 * - OGC API - Common Part 2 (20-024) Table 1 lists the Collections
 *   conformance class as https://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections
 *   (https scheme).
 * No draft or unimplemented capabilities are claimed.
 */
export const OGC_CONFORMANCE_CLASSES = [
  "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
  "https://www.opengis.net/spec/ogcapi-common-2/1.0/conf/collections",
] as const;

const CRS84 = "http://www.opengis.net/def/crs/OGC/1.3/CRS84";
const GREGORIAN = "http://www.opengis.net/def/uom/ISO-8601/0/Gregorian";
const JSON_TYPE = "application/json";
const GEOJSON_TYPE = "application/geo+json";
const FORMAT_CONTENT_TYPES: Record<OpenDataDistributionFormat, string> = {
  geojson: GEOJSON_TYPE,
  json: JSON_TYPE,
  csv: "text/csv; charset=utf-8",
};
const downloadQuerySchema = z.object({
  format: openDataDistributionFormatSchema.default("geojson"),
});
const LD_JSON_TYPE = "application/ld+json";

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const slugSchema = z.string().max(80).regex(SLUG_PATTERN);
const slugParamsSchema = z.object({ slug: slugSchema });
const collectionParamsSchema = z.object({ collectionId: slugSchema });
const featureParamsSchema = z.object({
  collectionId: slugSchema,
  featureId: z.string().min(1).max(200),
});
const exportParamsSchema = z.object({ id: z.string().uuid() });

export interface OpenDataPublicRouteDeps {
  pool: Pool;
  resolveTenant: TenantResolver;
  trustProxy: boolean;
  /** Per-tenant unauthenticated quota (Redis-backed with bounded fallback). */
  tenantQuota: QuotaBackend;
  /** Per-client unauthenticated quota, tenant-qualified. */
  clientQuota: QuotaBackend;
  cache: OpenDataPublicCache;
  cacheTtlSeconds?: number;
  /**
   * Hard cap of published datasets for the complete OGC collections and DCAT
   * catalog representations (config publicCatalogueMaxDatasets, default 100).
   * Exceeding it returns a documented bounded error instead of an unbounded
   * or silently truncated representation.
   */
  maxCatalogDatasets: number;
  /** Optional object storage used only for completed status signatures. */
  storage?: PublicOpenDataExportStatusOptions["storage"];
  /** Injectable signer for focused tests; production uses presignDownload. */
  presignDownload?: PublicOpenDataExportStatusOptions["presignDownload"];
  openDataExportMaxFeatures?: number;
  openDataExportMaxBytes?: number;
  openDataExportSignedUrlTtlSeconds?: number;
}

export function buildOgcConformance(): { conformsTo: string[] } {
  return { conformsTo: [...OGC_CONFORMANCE_CLASSES] };
}

/** OGC landing page with links to only the resources that actually exist. */
export function buildOgcLanding(baseUrl: string): { links: OgcLink[] } {
  return {
    links: [
      {
        rel: "self",
        href: `${baseUrl}/ogc`,
        type: JSON_TYPE,
        title: "OGC API - Features landing page",
      },
      {
        rel: "conformance",
        href: `${baseUrl}/ogc/conformance`,
        type: JSON_TYPE,
      },
      {
        rel: "data",
        href: `${baseUrl}/ogc/collections`,
        type: JSON_TYPE,
      },
      {
        // Core requires an API definition link. A minimal API definition is
        // published and linked as service-doc; OpenAPI conformance
        // (ogcapi-features-1 conf/oas30) is NOT claimed.
        rel: "service-doc",
        href: `${baseUrl}/ogc/api`,
        type: JSON_TYPE,
        title: "API definition",
      },
    ],
  };
}

/**
 * Minimal API definition resource linked from the landing page with
 * rel=service-doc. It intentionally does not claim OpenAPI conformance.
 */
export function buildOgcApiDefinition(
  baseUrl: string,
): Record<string, unknown> {
  return {
    title:
      "Public open data catalogue OGC API - Features Core-shaped interface",
    baseUrl: `${baseUrl}/ogc`,
    resources: [
      {
        path: "/conformance",
        rel: "conformance",
        description: "Conformance declaration",
      },
      {
        path: "/collections",
        rel: "data",
        description: "Published dataset collections",
      },
      {
        path: "/collections/{collectionId}",
        description: "Collection metadata",
      },
      {
        path: "/collections/{collectionId}/items",
        description: "GeoJSON features (WGS84 lon/lat)",
        parameters: ["bbox", "datetime", "limit", "offset"],
      },
      {
        path: "/collections/{collectionId}/items/{featureId}",
        description: "Individual feature",
      },
    ],
    note: "Minimal API definition linked with rel=service-doc; no OpenAPI conformance class is declared.",
  };
}

export interface OgcCollectionMetadataInput {
  dataset: OpenDataPublicDataset;
  selfUrl: string;
  itemsUrl: string;
  dcatUrl: string;
}

/** OGC collection metadata for one published dataset (collection id = slug). */
export function buildOgcCollectionMetadata(
  input: OgcCollectionMetadataInput,
): Record<string, unknown> {
  const { dataset } = input;
  const node: Record<string, unknown> = {
    id: dataset.slug,
    title: dataset.title,
    links: [
      { rel: "self", href: input.selfUrl, type: JSON_TYPE },
      { rel: "items", href: input.itemsUrl, type: GEOJSON_TYPE },
      {
        rel: "alternate",
        href: input.dcatUrl,
        type: LD_JSON_TYPE,
        title: "DCAT-AP dataset description",
      },
    ],
  };
  if (dataset.description) node.description = dataset.description;
  if (dataset.keywords.length > 0) node.keywords = dataset.keywords;
  const extent: Record<string, unknown> = {};
  if (dataset.spatialCoverage) {
    extent.spatial = {
      bbox: [dataset.spatialCoverage],
      crs: CRS84,
    };
  }
  if (
    dataset.temporalCoverage &&
    (dataset.temporalCoverage.start || dataset.temporalCoverage.end)
  ) {
    extent.temporal = {
      interval: [
        [dataset.temporalCoverage.start, dataset.temporalCoverage.end],
      ],
      trs: GREGORIAN,
    };
  }
  if (Object.keys(extent).length > 0) node.extent = extent;
  return node;
}

interface LoadedRepresentation {
  contentType: string;
  body: unknown;
  lastModified: Date | null;
  headers?: Record<string, string>;
}

function publicClientQuotaKey(
  tenantId: string,
  clientAddress: string,
): string {
  // Hash the client address so raw IPs are not stored in Redis quota keys.
  const digest = createHash("sha256")
    .update(clientAddress)
    .digest("hex")
    .slice(0, 32);
  return `client:${tenantId}:${digest}`;
}

/**
 * Anonymous public catalogue routes under /public/open-data. Tenants resolve
 * exclusively from the trusted host path; staff routes under /open-data and
 * the future web public routes under /open-data are unaffected.
 */
export function registerOpenDataPublicRoutes(
  app: FastifyInstance,
  deps: OpenDataPublicRouteDeps,
): void {
  const cacheTtlSeconds = deps.cacheTtlSeconds ?? 60;

  async function resolveActiveTenant(
    request: FastifyRequest,
  ): Promise<{ tenant: HostTenant; host: string }> {
    const host = requestHost({
      host: request.headers.host,
      forwardedHost: request.headers["x-forwarded-host"] as
        | string
        | undefined,
      trustProxy: deps.trustProxy,
    });
    if (!host) throw new NotFoundError("Unknown tenant");
    let tenant: HostTenant | null;
    try {
      tenant = await deps.resolveTenant(host);
    } catch {
      // Resolver failures fail closed without revealing service state.
      throw new NotFoundError("Unknown tenant");
    }
    if (!tenant || tenant.status !== "active") {
      throw new NotFoundError("Unknown tenant");
    }
    return { tenant, host };
  }

  async function enforcePublicQuota(
    request: FastifyRequest,
    tenantId: string,
  ): Promise<void> {
    try {
      const tenantResult = await deps.tenantQuota.consume(tenantId);
      if (!tenantResult.allowed) {
        throw new RateLimitError(tenantResult.retryAfterSeconds);
      }
      const clientResult = await deps.clientQuota.consume(
        publicClientQuotaKey(tenantId, request.ip),
      );
      if (!clientResult.allowed) {
        throw new RateLimitError(clientResult.retryAfterSeconds);
      }
    } catch (error) {
      if (error instanceof RateLimitError) throw error;
      // Quota backend failures fail closed rather than allowing unlimited access.
      throw new PublicCatalogueUnavailableError(
        "Public rate limiting is temporarily unavailable",
      );
    }
  }

  /**
   * Base URL for response links, built from the SAME resolved host and
   * request protocol that are part of every cache key. This prevents
   * same-tenant cache poisoning: a proxied request (raw Host proxy.internal +
   * X-Forwarded-Host alpha.test) and a direct request can never share a cache
   * entry with different link bodies.
   */
  function publicBaseUrl(request: FastifyRequest, host: string): string {
    return `${request.protocol}://${host}/public/open-data`;
  }

  async function serve(
    request: FastifyRequest,
    reply: FastifyReply,
    options: {
      cacheKey: string;
      load: () => Promise<LoadedRepresentation>;
      /**
       * Strong validator bound to the data version instead of the response
       * bytes. Required when the body contains per-request values such as a
       * response-generation timeStamp.
       */
      etag?: string;
      /** Inject a fresh response-generation timeStamp into a cached JSON body. */
      freshTimeStamp?: boolean;
    },
  ): Promise<void> {
    // Cache failures always degrade to the database path, whatever the cache
    // implementation does.
    let entry: Awaited<ReturnType<OpenDataPublicCache["get"]>> = null;
    try {
      entry = await deps.cache.get(options.cacheKey);
    } catch {
      entry = null;
    }
    let extraHeaders: Record<string, string> = {};
    if (!entry) {
      const loaded = await options.load();
      extraHeaders = loaded.headers ?? {};
      entry = {
        contentType: loaded.contentType,
        body: JSON.stringify(loaded.body),
        lastModified: loaded.lastModified?.toISOString() ?? null,
      };
      try {
        await deps.cache.set(options.cacheKey, entry);
      } catch {
        // Ignore cache write failures.
      }
    }
    const etag = options.etag ?? etagForBody(entry.body);
    let body = entry.body;
    if (options.freshTimeStamp) {
      try {
        const parsed = JSON.parse(entry.body) as Record<string, unknown>;
        parsed.timeStamp = new Date().toISOString();
        body = JSON.stringify(parsed);
      } catch {
        // Keep the cached body if it cannot be adjusted.
      }
    }
    const headers: Record<string, string> = {
      etag,
      "cache-control": `public, max-age=${cacheTtlSeconds}`,
      // Host-aware variation: response bodies embed host-based links.
      vary: "Host, X-Forwarded-Host",
      ...extraHeaders,
      ...(entry.lastModified
        ? { "last-modified": entry.lastModified }
        : {}),
    };
    if (ifNoneMatchMatches(request.headers["if-none-match"], etag)) {
      reply.code(304).headers(headers).send();
      return;
    }
    if (
      entry.lastModified &&
      ifModifiedSinceMatches(
        request.headers["if-modified-since"],
        entry.lastModified,
      )
    ) {
      reply.code(304).headers(headers).send();
      return;
    }
    reply
      .code(200)
      .headers(headers)
      .type(entry.contentType)
      .send(body);
  }

  /** Maps unexpected failures to the generic 503; typed errors pass through. */
  function handle(
    handler: (request: FastifyRequest, reply: FastifyReply) => Promise<void>,
  ) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        await handler(request, reply);
      } catch (error) {
        if (error instanceof AppError || error instanceof ZodError) {
          throw error;
        }
        request.log.error(
          { err: error },
          "public open data request failed",
        );
        throw new PublicCatalogueUnavailableError();
      }
    };
  }

  function lastModifiedOf(source: PublicDatasetSource): Date {
    return new Date(
      Math.max(
        source.datasetUpdatedAt.getTime(),
        source.layerUpdatedAt.getTime(),
      ),
    );
  }

  const noStoreHeaders = {
    "cache-control": "no-store",
    vary: "Host, X-Forwarded-Host",
  } as const;

  app.get(
    "/public/open-data/datasets/:slug/download",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { slug } = slugParamsSchema.parse(request.params);
      const { format } = downloadQuerySchema.parse(request.query ?? {});
      const result = await readBoundedPublicOpenDataExport(
        deps.pool,
        tenant.tenantId,
        slug,
        {
          maxFeatures:
            deps.openDataExportMaxFeatures ?? OPEN_DATA_EXPORT_MAX_FEATURES,
          maxBytes: deps.openDataExportMaxBytes ?? OPEN_DATA_EXPORT_MAX_BYTES,
        },
        format,
      );
      if (result.kind === "sync") {
        const body = result.text;
        return reply
          .code(200)
          .headers({
            ...noStoreHeaders,
            "content-disposition": `attachment; filename="${slug}.${format}"`,
            "content-length": String(Buffer.byteLength(body, "utf8")),
          })
          .type(FORMAT_CONTENT_TYPES[format])
          .send(body);
      }

      const job = await queuePublicOpenDataExport(
        deps.pool,
        tenant.tenantId,
        slug,
        format,
      );
      const statusUrl = `${publicBaseUrl(request, host)}/exports/${job.id}`;
      const parsedResponse =
        openDataPublicExportStatusResponseSchema.safeParse({
          ...toPublicOpenDataExport(job),
          statusUrl,
        });
      if (!parsedResponse.success) {
        throw new PublicCatalogueUnavailableError();
      }
      const response = parsedResponse.data;
      return reply
        .code(202)
        .headers({ ...noStoreHeaders, location: statusUrl })
        .send(response);
    }),
  );

  app.get(
    "/public/open-data/exports/:id",
    handle(async (request, reply) => {
      const { tenant } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { id } = exportParamsSchema.parse(request.params);
      const result = await getPublicOpenDataExportStatus(
        deps.pool,
        tenant.tenantId,
        id,
        {
          storage: deps.storage ?? null,
          signedUrlTtlSeconds:
            deps.openDataExportSignedUrlTtlSeconds ??
            OPEN_DATA_EXPORT_SIGNED_URL_TTL_SECONDS,
          presignDownload: deps.presignDownload,
        },
      );
      if (!result) throw new NotFoundError("Open data export not found");
      return reply.code(200).headers(noStoreHeaders).send(result);
    }),
  );

  app.get(
    "/public/open-data/datasets",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const query = openDataPublicListQuerySchema.parse(request.query);
      const stamp = await getPublicCatalogStamp(deps.pool, tenant.tenantId);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "datasets",
          datasetVersion: stamp.version,
          query: {
            q: query.q,
            category: query.category,
            keyword: query.keyword,
            limit: query.limit,
            offset: query.offset,
          },
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: await listPublicOpenDataDatasets(
            deps.pool,
            tenant.tenantId,
            {
              q: query.q,
              category: query.category,
              keyword: query.keyword,
            },
            { limit: query.limit, offset: query.offset },
          ),
          lastModified: stamp.lastModified,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/datasets/:slug",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { slug } = slugParamsSchema.parse(request.params);
      const source = await getPublicDatasetSource(
        deps.pool,
        tenant.tenantId,
        slug,
      );
      if (!source) throw new NotFoundError("Open data dataset not found");
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "dataset",
          datasetSlug: slug,
          datasetVersion: source.datasetVersion,
          layerVersion: source.layerVersion,
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: source.dataset,
          lastModified: source.datasetUpdatedAt,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/ogc",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const baseUrl = publicBaseUrl(request, host);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:landing",
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: buildOgcLanding(baseUrl),
          lastModified: null,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/conformance",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:conformance",
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: buildOgcConformance(),
          lastModified: null,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/api",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const baseUrl = publicBaseUrl(request, host);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:api",
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: buildOgcApiDefinition(baseUrl),
          lastModified: null,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/collections",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      // OGC API - Common Part 2 defines no pagination or filtering semantics
      // for the collections response, so the complete published list is
      // returned within the configured hard cap (deps.maxCatalogDatasets) and
      // query parameters are not honoured. Tenants above the cap receive a
      // documented bounded error instead of an unbounded representation.
      const stamp = await getPublicCatalogStamp(deps.pool, tenant.tenantId);
      const baseUrl = publicBaseUrl(request, host);
      const collectionsBase = `${baseUrl}/ogc/collections`;
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:collections",
          datasetVersion: stamp.version,
        }),
        load: async () => {
          const datasets = await listCappedPublicOpenDataDatasets(
            deps.pool,
            tenant.tenantId,
            deps.maxCatalogDatasets,
          );
          const links: OgcLink[] = [
            { rel: "self", href: collectionsBase, type: JSON_TYPE },
          ];
          return {
            contentType: JSON_TYPE,
            body: {
              links,
              collections: datasets.map((dataset) =>
                buildOgcCollectionMetadata({
                  dataset,
                  selfUrl: `${collectionsBase}/${dataset.slug}`,
                  itemsUrl: `${collectionsBase}/${dataset.slug}/items`,
                  dcatUrl: `${baseUrl}/dcat/datasets/${dataset.slug}`,
                }),
              ),
            },
            lastModified: stamp.lastModified,
          };
        },
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/collections/:collectionId",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { collectionId } = collectionParamsSchema.parse(request.params);
      const source = await getPublicDatasetSource(
        deps.pool,
        tenant.tenantId,
        collectionId,
      );
      if (!source) throw new NotFoundError("Collection not found");
      const baseUrl = publicBaseUrl(request, host);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:collection",
          datasetSlug: collectionId,
          datasetVersion: source.datasetVersion,
          layerVersion: source.layerVersion,
        }),
        load: async () => ({
          contentType: JSON_TYPE,
          body: buildOgcCollectionMetadata({
            dataset: source.dataset,
            selfUrl: `${baseUrl}/ogc/collections/${collectionId}`,
            itemsUrl: `${baseUrl}/ogc/collections/${collectionId}/items`,
            dcatUrl: `${baseUrl}/dcat/datasets/${collectionId}`,
          }),
          lastModified: source.datasetUpdatedAt,
        }),
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/collections/:collectionId/items",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { collectionId } = collectionParamsSchema.parse(request.params);
      const query = openDataPublicItemsQuerySchema.parse(request.query);
      const source = await getPublicDatasetSource(
        deps.pool,
        tenant.tenantId,
        collectionId,
      );
      if (!source) throw new NotFoundError("Collection not found");
      const baseUrl = publicBaseUrl(request, host);
      const itemsBase = `${baseUrl}/ogc/collections/${collectionId}/items`;
      const pageUrl = (offset: number) => {
        const params = new URLSearchParams();
        if (query.bbox) params.set("bbox", query.bbox.join(","));
        if (query.datetime) params.set("datetime", query.datetime);
        params.set("limit", String(query.limit));
        params.set("offset", String(offset));
        return `${itemsBase}?${params.toString()}`;
      };
      const lastModified = lastModifiedOf(source);
      const cacheKey = openDataCacheKey({
        tenantId: tenant.tenantId,
        host,
        protocol: request.protocol,
        resource: "ogc:items",
        datasetSlug: collectionId,
        datasetVersion: source.datasetVersion,
        layerVersion: source.layerVersion,
        query: {
          bbox: query.bbox,
          datetime: query.datetime,
          limit: query.limit,
          offset: query.offset,
        },
      });
      await serve(request, reply, {
        cacheKey,
        // The FeatureCollection body carries a per-request response-generation
        // timeStamp (OGC semantics), so the strong validator is bound to the
        // data version and normalized query (the cache key) instead of the
        // response bytes. Last-Modified likewise tracks the data version.
        etag: etagForBody(cacheKey),
        freshTimeStamp: true,
        load: async () => {
          // OGC Core datetime semantics: layer_features has no temporal
          // geometry, so every feature matches all valid datetime expressions
          // (Core match-all rule). imported_at is deliberately NOT used as
          // temporal geometry. The datetime parameter is validated by the
          // query schema, preserved in pagination links and the cache key.
          const result = await listPublicCollectionItems(
            deps.pool,
            tenant.tenantId,
            collectionId,
            { bbox: query.bbox, limit: query.limit, offset: query.offset },
          );
          return {
            contentType: GEOJSON_TYPE,
            body: buildOgcItemsPage({
              features: result.features,
              hasMore: result.hasMore,
              limit: query.limit,
              offset: query.offset,
              selfUrl: pageUrl(query.offset),
              collectionUrl: `${baseUrl}/ogc/collections/${collectionId}`,
              pageUrl,
              timeStamp: new Date().toISOString(),
            }),
            lastModified,
          };
        },
      });
    }),
  );

  app.get(
    "/public/open-data/ogc/collections/:collectionId/items/:featureId",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { collectionId, featureId } = featureParamsSchema.parse(
        request.params,
      );
      const source = await getPublicDatasetSource(
        deps.pool,
        tenant.tenantId,
        collectionId,
      );
      if (!source) throw new NotFoundError("Collection not found");
      const baseUrl = publicBaseUrl(request, host);
      const itemsBase = `${baseUrl}/ogc/collections/${collectionId}/items`;
      const lastModified = lastModifiedOf(source);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "ogc:feature",
          datasetSlug: collectionId,
          datasetVersion: source.datasetVersion,
          layerVersion: source.layerVersion,
          query: { featureId },
        }),
        load: async () => {
          const feature = await getPublicCollectionFeature(
            deps.pool,
            tenant.tenantId,
            collectionId,
            featureId,
          );
          return {
            contentType: GEOJSON_TYPE,
            body: {
              type: "Feature",
              id: feature.id,
              geometry: feature.geometry,
              properties: feature.properties,
              links: [
                {
                  rel: "self",
                  href: `${itemsBase}/${encodeURIComponent(feature.id)}`,
                  type: GEOJSON_TYPE,
                },
                {
                  rel: "collection",
                  href: `${baseUrl}/ogc/collections/${collectionId}`,
                  type: JSON_TYPE,
                },
              ],
            },
            lastModified,
          };
        },
      });
    }),
  );

  app.get(
    "/public/open-data/dcat",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      // DCAT-AP 3.0.1 defines no pagination or filtering semantics for
      // Catalog resources, so the complete published catalog is returned
      // within the configured hard cap (deps.maxCatalogDatasets) and query
      // parameters are not honoured. Tenants above the cap receive a
      // documented bounded error instead of an unbounded representation.
      const stamp = await getPublicCatalogStamp(deps.pool, tenant.tenantId);
      const baseUrl = publicBaseUrl(request, host);
      const publisherName = tenant.name ?? tenant.slug ?? "Open data";
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "dcat:catalog",
          datasetVersion: stamp.version,
        }),
        load: async () => {
          const datasets = await listCappedPublicOpenDataDatasets(
            deps.pool,
            tenant.tenantId,
            deps.maxCatalogDatasets,
          );
          return {
            contentType: LD_JSON_TYPE,
            body: buildDcatCatalog({
              datasets,
              baseUrl,
              title: `${publisherName} open data catalogue`,
              publisherName,
              datasetUrl: (slug) => `${baseUrl}/dcat/datasets/${slug}`,
              itemsUrl: (slug) =>
                `${baseUrl}/ogc/collections/${slug}/items`,
            }),
            lastModified: stamp.lastModified,
          };
        },
      });
    }),
  );

  app.get(
    "/public/open-data/dcat/datasets/:slug",
    handle(async (request, reply) => {
      const { tenant, host } = await resolveActiveTenant(request);
      await enforcePublicQuota(request, tenant.tenantId);
      const { slug } = slugParamsSchema.parse(request.params);
      const source = await getPublicDatasetSource(
        deps.pool,
        tenant.tenantId,
        slug,
      );
      if (!source) throw new NotFoundError("Open data dataset not found");
      const baseUrl = publicBaseUrl(request, host);
      await serve(request, reply, {
        cacheKey: openDataCacheKey({
          tenantId: tenant.tenantId,
          host,
          protocol: request.protocol,
          resource: "dcat:dataset",
          datasetSlug: slug,
          datasetVersion: source.datasetVersion,
          layerVersion: source.layerVersion,
        }),
        load: async () => ({
          contentType: LD_JSON_TYPE,
          body: buildDcatDataset(source.dataset, {
            datasetUrl: `${baseUrl}/dcat/datasets/${slug}`,
            itemsUrl: `${baseUrl}/ogc/collections/${slug}/items`,
          }),
          lastModified: source.datasetUpdatedAt,
        }),
      });
    }),
  );
}
