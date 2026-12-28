import type { PaginatedResult, Pool, PoolClient } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  paginatedQuery,
  withTenantTransaction,
} from "@civitas/db";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  openDataBboxSchema,
  openDataCategoriesSchema,
  openDataDistributionFormatsSchema,
  openDataKeywordsSchema,
  openDataPropertyAllowlistSchema,
  openDataPublicDatasetSchema,
  openDataTemporalCoverageSchema,
  type OpenDataBbox,
  type OpenDataDistributionFormat,
  type OpenDataLicence,
  type OpenDataPublicationState,
  type OpenDataPublicDataset,
  type OpenDataUpdateFrequency,
} from "@civitas/contracts";
import {
  AppError,
  BadRequestError,
  NotFoundError,
} from "@civitas/service-kit";

/**
 * Public dataset columns. Contact and provenance are deliberately NOT
 * selected: public metadata is built from an explicit allowlist of columns,
 * and the property allowlist is used only for feature projection, never
 * exposed in metadata responses.
 */
const PUBLIC_DATASET_COLUMNS = `d.id, d.tenant_id, d.slug, d.title, d.description,
  d.keywords, d.categories, d.publisher,
  d.bbox_xmin, d.bbox_ymin, d.bbox_xmax, d.bbox_ymax,
  d.temporal_start, d.temporal_end, l.layer_id, d.licence,
  d.update_frequency, d.formats, d.format, d.publication_date,
  d.modification_date, d.allowed_properties, d.status, d.version,
  d.published_at, d.updated_at`;

const PUBLIC_DATASET_JOIN = `FROM open_data_datasets d
  JOIN open_data_dataset_layers l
    ON l.tenant_id = d.tenant_id AND l.dataset_id = d.id`;

interface PublicDatasetRow {
  id: string;
  tenant_id: string;
  slug: string;
  title: string;
  description: string | null;
  keywords: unknown;
  categories: unknown;
  publisher: string | null;
  bbox_xmin: number | null;
  bbox_ymin: number | null;
  bbox_xmax: number | null;
  bbox_ymax: number | null;
  temporal_start: Date | null;
  temporal_end: Date | null;
  layer_id: string;
  licence: OpenDataLicence;
  update_frequency: OpenDataUpdateFrequency;
  formats: unknown;
  format: OpenDataDistributionFormat;
  publication_date: Date | null;
  modification_date: Date | null;
  allowed_properties: unknown;
  status: OpenDataPublicationState;
  version: number;
  published_at: Date | null;
  updated_at: Date;
}

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function mapPublicDataset(row: PublicDatasetRow): OpenDataPublicDataset {
  const spatialCoverage =
    row.bbox_xmin !== null &&
    row.bbox_ymin !== null &&
    row.bbox_xmax !== null &&
    row.bbox_ymax !== null
      ? openDataBboxSchema.parse([
          row.bbox_xmin,
          row.bbox_ymin,
          row.bbox_xmax,
          row.bbox_ymax,
        ])
      : null;
  const temporalCoverage =
    row.temporal_start !== null || row.temporal_end !== null
      ? openDataTemporalCoverageSchema.parse({
          start: iso(row.temporal_start),
          end: iso(row.temporal_end),
        })
      : null;
  return openDataPublicDatasetSchema.parse({
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    keywords: openDataKeywordsSchema.parse(row.keywords),
    categories: openDataCategoriesSchema.parse(row.categories),
    publisher: row.publisher,
    spatialCoverage,
    temporalCoverage,
    licence: row.licence,
    updateFrequency: row.update_frequency,
    formats: openDataDistributionFormatsSchema.parse(row.formats),
    format: row.format,
    publicationDate: iso(row.publication_date),
    modificationDate: iso(row.modification_date),
    publishedAt: iso(row.published_at),
  });
}

function publicTenantScope(tenantId: string) {
  // Anonymous public reads run under the service actor; RLS and every query
  // still carry the explicit tenant predicate.
  return { tenantId, actorId: SYSTEM_ACTOR_ID };
}

function assertListParams(limit: number, offset: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > OPEN_DATA_MAX_LIST_LIMIT) {
    throw new BadRequestError("Invalid list limit");
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new BadRequestError("Invalid list offset");
  }
}

export interface PublicDatasetFilters {
  q?: string;
  category?: string;
  keyword?: string;
}

export interface PublicListParams {
  limit: number;
  offset: number;
}

/**
 * Anonymous dataset listing. Only `status = 'published'` rows are ever
 * selected, including after a withdrawal; drafts and withdrawn datasets are
 * indistinguishable from missing ones.
 */
export async function listPublicOpenDataDatasets(
  pool: Pool,
  tenantId: string,
  filters: PublicDatasetFilters = {},
  params: PublicListParams = {
    limit: OPEN_DATA_DEFAULT_LIST_LIMIT,
    offset: 0,
  },
): Promise<PaginatedResult<OpenDataPublicDataset>> {
  assertListParams(params.limit, params.offset);
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    (client) => {
      const conditions = ["d.tenant_id = $1", "d.status = 'published'"];
      const values: unknown[] = [tenantId];
      if (filters.q) {
        // Actual PostgreSQL full-text search. websearch_to_tsquery safely
        // parses arbitrary user input (it never raises a syntax error) and q
        // is bounded to 200 characters by the public query schema. The GIN
        // index in migration 009_open_data_public_search.sql matches this
        // to_tsvector expression exactly.
        values.push(filters.q);
        conditions.push(
          `to_tsvector('simple',
             coalesce(d.title, '') || ' ' || coalesce(d.description, '') || ' ' ||
             coalesce(d.slug, '') || ' ' || coalesce(d.publisher, '') || ' ' ||
             coalesce(d.keywords::text, '') || ' ' || coalesce(d.categories::text, ''))
           @@ websearch_to_tsquery('simple', $${values.length})`,
        );
      }
      if (filters.category) {
        values.push(JSON.stringify([filters.category]));
        conditions.push(`d.categories @> $${values.length}::jsonb`);
      }
      if (filters.keyword) {
        values.push(JSON.stringify([filters.keyword]));
        conditions.push(`d.keywords @> $${values.length}::jsonb`);
      }
      const where = conditions.join(" AND ");
      return paginatedQuery<PublicDatasetRow, OpenDataPublicDataset>(client, {
        countSql: `SELECT COUNT(*)::text AS count ${PUBLIC_DATASET_JOIN} WHERE ${where}`,
        countParams: values,
        dataSql: `SELECT ${PUBLIC_DATASET_COLUMNS} ${PUBLIC_DATASET_JOIN}
                  WHERE ${where}
                  ORDER BY d.published_at DESC NULLS LAST, d.slug`,
        dataParams: values,
        params,
        mapRow: mapPublicDataset,
      });
    },
  );
}

/**
 * Internal public source descriptor: sanitized public metadata plus the
 * version components used for cache keys and Last-Modified. The property
 * allowlist never leaves the server; it only drives feature projection.
 */
export interface PublicDatasetSource {
  dataset: OpenDataPublicDataset;
  datasetVersion: number;
  layerId: string;
  layerVersion: number;
  datasetUpdatedAt: Date;
  layerUpdatedAt: Date;
  allowedProperties: string[];
}

interface PublicDatasetSourceRow extends PublicDatasetRow {
  layer_version: number;
  layer_updated_at: Date;
}

/**
 * Deterministic bounded error raised when a tenant's published dataset count
 * exceeds the configured hard cap for the complete OGC collections and DCAT
 * catalog representations. 409 Conflict is used because the catalogue state
 * deterministically conflicts with serving a complete representation; it is
 * deliberately distinct from the generic 503 service-failure behaviour.
 */
export class PublicCatalogueLimitError extends AppError {
  constructor(limit: number) {
    super(
      "catalogue_limit_exceeded",
      409,
      `Published dataset count exceeds the configured public catalogue limit of ${limit}`,
      { limit },
    );
  }
}

/**
 * Complete published catalogue for standards-shaped list resources (OGC
 * collections, DCAT catalog). Those standards define no pagination semantics,
 * so instead of inventing any we enforce a configured hard cap: the query is
 * bounded to cap + 1 rows and PublicCatalogueLimitError is raised when the
 * tenant exceeds the cap. The representation is never silently truncated.
 * Published-only filtering and tenant scoping are always enforced.
 */
export async function listCappedPublicOpenDataDatasets(
  pool: Pool,
  tenantId: string,
  cap: number,
): Promise<OpenDataPublicDataset[]> {
  if (!Number.isInteger(cap) || cap < 1) {
    throw new BadRequestError("Invalid public catalogue cap");
  }
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const result = await client.query<PublicDatasetRow>(
        `SELECT ${PUBLIC_DATASET_COLUMNS} ${PUBLIC_DATASET_JOIN}
         WHERE d.tenant_id = $1 AND d.status = 'published'
         ORDER BY d.published_at DESC NULLS LAST, d.slug
         LIMIT $2`,
        [tenantId, cap + 1],
      );
      if (result.rows.length > cap) {
        throw new PublicCatalogueLimitError(cap);
      }
      return result.rows.map(mapPublicDataset);
    },
  );
}

async function selectPublicDatasetSource(
  client: PoolClient,
  tenantId: string,
  slug: string,
): Promise<PublicDatasetSource | null> {
  const result = await client.query<PublicDatasetSourceRow>(
    `SELECT ${PUBLIC_DATASET_COLUMNS}, la.version AS layer_version,
            la.updated_at AS layer_updated_at
     ${PUBLIC_DATASET_JOIN}
     JOIN layers la ON la.tenant_id = l.tenant_id AND la.id = l.layer_id
     WHERE d.tenant_id = $1 AND d.slug = $2 AND d.status = 'published'`,
    [tenantId, slug],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    dataset: mapPublicDataset(row),
    datasetVersion: row.version,
    layerId: row.layer_id,
    layerVersion: row.layer_version,
    datasetUpdatedAt: row.updated_at,
    layerUpdatedAt: row.layer_updated_at,
    allowedProperties: openDataPropertyAllowlistSchema.parse(
      row.allowed_properties,
    ),
  };
}

/** Published dataset source or null; used for cache versioning and features. */
export async function getPublicDatasetSource(
  pool: Pool,
  tenantId: string,
  slug: string,
): Promise<PublicDatasetSource | null> {
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    (client) => selectPublicDatasetSource(client, tenantId, slug),
  );
}

/**
 * Monotonic catalogue stamp for list-level cache keys. Every dataset write
 * (insert, update, publish, withdraw) increments `version`, so SUM(version)
 * changes on any catalogue mutation and stale entries become unreachable.
 */
export interface PublicCatalogStamp {
  version: string;
  lastModified: Date | null;
}

export async function getPublicCatalogStamp(
  pool: Pool,
  tenantId: string,
): Promise<PublicCatalogStamp> {
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const result = await client.query<{
        version: string;
        last_modified: Date | null;
      }>(
        `SELECT COALESCE(SUM(version), 0)::text AS version,
                MAX(updated_at) AS last_modified
         FROM open_data_datasets WHERE tenant_id = $1`,
        [tenantId],
      );
      const row = result.rows[0];
      return {
        version: row?.version ?? "0",
        lastModified: row?.last_modified ?? null,
      };
    },
  );
}

/** Latest completed import of the source layer; historical imports never serve features. */
async function latestCompletedImportId(
  client: PoolClient,
  tenantId: string,
  layerId: string,
): Promise<string | null> {
  const result = await client.query<{ id: string }>(
    `SELECT id FROM import_jobs
     WHERE tenant_id = $1 AND layer_id = $2 AND status = 'completed'
     ORDER BY completed_at DESC NULLS LAST, created_at DESC, id DESC
     LIMIT 1`,
    [tenantId, layerId],
  );
  return result.rows[0]?.id ?? null;
}

export interface PublicOpenDataFeature {
  type: "Feature";
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
}

interface FeatureRow {
  id: string;
  source_feature_id: string | null;
  geometry: unknown;
  properties: Record<string, unknown>;
}

/**
 * Projects only explicitly allowed properties. Raw `layer_features.properties`
 * never leave the server: every key outside the dataset allowlist is dropped.
 */
export function projectPublicProperties(
  properties: Record<string, unknown> | null | undefined,
  allowedProperties: readonly string[],
): Record<string, unknown> {
  if (!properties) return {};
  const projected: Record<string, unknown> = {};
  for (const name of allowedProperties) {
    if (Object.prototype.hasOwnProperty.call(properties, name)) {
      projected[name] = properties[name];
    }
  }
  return projected;
}

/**
 * Public feature id: the source GeoJSON id when present, otherwise the feature
 * row UUID. IDs without a source id can change when a new import replaces the
 * layer contents.
 */
export function publicFeatureId(row: {
  id: string;
  source_feature_id: string | null;
}): string {
  return row.source_feature_id ?? row.id;
}

function mapFeature(row: FeatureRow, allowedProperties: readonly string[]) {
  return {
    type: "Feature" as const,
    id: publicFeatureId(row),
    geometry: row.geometry,
    properties: projectPublicProperties(row.properties, allowedProperties),
  };
}

export interface PublicCollectionItemsResult {
  features: PublicOpenDataFeature[];
  /**
   * Whether another page exists, derived from a bounded limit + 1 query.
   * numberMatched is deliberately not computed: the unbounded COUNT(*) query
   * is removed.
   */
  hasMore: boolean;
}

export interface PublicItemsQuery {
  bbox?: OpenDataBbox;
  limit: number;
  offset: number;
}

/**
 * Collection items from the latest completed import of the source layer only.
 * A published dataset without a completed import yields an empty collection.
 */
export async function listPublicCollectionItems(
  pool: Pool,
  tenantId: string,
  slug: string,
  query: PublicItemsQuery,
): Promise<PublicCollectionItemsResult> {
  assertListParams(query.limit, query.offset);
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const source = await selectPublicDatasetSource(client, tenantId, slug);
      if (!source) throw new NotFoundError("Collection not found");
      const importId = await latestCompletedImportId(
        client,
        tenantId,
        source.layerId,
      );
      if (!importId) return { features: [], hasMore: false };

      const conditions = [
        "f.tenant_id = $1",
        "f.layer_id = $2",
        "f.import_job_id = $3",
      ];
      const values: unknown[] = [tenantId, source.layerId, importId];
      if (query.bbox) {
        const [minLon, minLat, maxLon, maxLat] = query.bbox;
        values.push(minLon, minLat, maxLon, maxLat);
        const base = values.length - 3;
        conditions.push(
          `f.geometry && ST_MakeEnvelope($${base}, $${base + 1}, $${base + 2}, $${base + 3}, 4326)`,
        );
      }
      const where = conditions.join(" AND ");
      // Bounded pagination without an unbounded COUNT(*): fetch limit + 1
      // rows; the extra row only decides whether a next link exists.
      const dataResult = await client.query<FeatureRow>(
        `SELECT f.id, f.source_feature_id,
                ST_AsGeoJSON(f.geometry)::json AS geometry, f.properties
         FROM layer_features f
         WHERE ${where}
         ORDER BY f.id
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, query.limit + 1, query.offset],
      );
      const hasMore = dataResult.rows.length > query.limit;
      return {
        hasMore,
        features: dataResult.rows
          .slice(0, query.limit)
          .map((row) => mapFeature(row, source.allowedProperties)),
      };
    },
  );
}

/**
 * Individual feature by source GeoJSON id, or by row UUID for features that
 * have no source id. Unknown ids and unpublished collections are 404.
 */
export async function getPublicCollectionFeature(
  pool: Pool,
  tenantId: string,
  slug: string,
  featureId: string,
): Promise<PublicOpenDataFeature> {
  return withTenantTransaction(
    pool,
    publicTenantScope(tenantId),
    async (client) => {
      const source = await selectPublicDatasetSource(client, tenantId, slug);
      if (!source) throw new NotFoundError("Collection not found");
      const importId = await latestCompletedImportId(
        client,
        tenantId,
        source.layerId,
      );
      if (!importId) throw new NotFoundError("Feature not found");
      const result = await client.query<FeatureRow>(
        `SELECT f.id, f.source_feature_id,
                ST_AsGeoJSON(f.geometry)::json AS geometry, f.properties
         FROM layer_features f
         WHERE f.tenant_id = $1 AND f.layer_id = $2 AND f.import_job_id = $3
           AND (f.source_feature_id = $4
                OR (f.source_feature_id IS NULL AND f.id::text = $4))
         LIMIT 1`,
        [tenantId, source.layerId, importId, featureId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Feature not found");
      return mapFeature(row, source.allowedProperties);
    },
  );
}

export interface OgcLink {
  rel: string;
  href: string;
  type?: string;
  title?: string;
}

export interface OgcFeature {
  type: "Feature";
  id: string;
  geometry: unknown;
  properties: Record<string, unknown>;
  links?: OgcLink[];
}

/** GeoJSON Feature with optional OGC links. */
export function buildOgcFeature(
  feature: PublicOpenDataFeature,
  links: OgcLink[] = [],
): OgcFeature {
  return {
    type: "Feature",
    id: feature.id,
    geometry: feature.geometry,
    properties: feature.properties,
    ...(links.length > 0 ? { links } : {}),
  };
}

export interface OgcFeatureCollection {
  type: "FeatureCollection";
  features: OgcFeature[];
  /** Bounded page size; numberMatched is omitted (no unbounded COUNT). */
  numberReturned: number;
  links: OgcLink[];
  timeStamp: string;
}

export interface OgcItemsPageInput {
  features: PublicOpenDataFeature[];
  /** Whether another page exists (from the bounded limit + 1 query). */
  hasMore: boolean;
  limit: number;
  offset: number;
  selfUrl: string;
  collectionUrl: string;
  pageUrl: (offset: number) => string;
  /** Response generation time (OGC FeatureCollection semantics). */
  timeStamp: string;
}

/** OGC API - Features style paginated FeatureCollection. */
export function buildOgcItemsPage(input: OgcItemsPageInput): OgcFeatureCollection {
  const links: OgcLink[] = [
    { rel: "self", href: input.selfUrl, type: "application/geo+json" },
    { rel: "collection", href: input.collectionUrl, type: "application/json" },
  ];
  if (input.offset > 0) {
    links.push({
      rel: "prev",
      href: input.pageUrl(Math.max(0, input.offset - input.limit)),
      type: "application/geo+json",
    });
  }
  if (input.hasMore) {
    links.push({
      rel: "next",
      href: input.pageUrl(input.offset + input.limit),
      type: "application/geo+json",
    });
  }
  return {
    type: "FeatureCollection",
    features: input.features.map((feature) => buildOgcFeature(feature)),
    numberReturned: input.features.length,
    links,
    timeStamp: input.timeStamp,
  };
}
