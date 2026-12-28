import type { Pool, PoolClient } from "@civitas/db";
import { paginatedQuery, withTenantTransaction } from "@civitas/db";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  OPEN_DATA_PUBLICATION_STATES,
  openDataBboxSchema,
  openDataCategoriesSchema,
  openDataDatasetInputSchema,
  openDataDistributionFormatsSchema,
  openDataKeywordsSchema,
  openDataProvenanceSchema,
  openDataPropertyAllowlistSchema,
  openDataTemporalCoverageSchema,
  openDataDatasetUpdateSchema,
  type OpenDataDataset,
  type OpenDataDatasetInput,
  type OpenDataDatasetListResponse,
  type OpenDataPublicationState,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";

export type OpenDataDatasetTransition =
  | "publish"
  | "withdraw"
  | "published"
  | "withdrawn";

export type OpenDataDatasetUpdateInput = Partial<OpenDataDatasetInput>;

export interface OpenDataDatasetListQuery {
  limit?: number;
  offset?: number;
  status?: OpenDataPublicationState;
  q?: string;
}

const DATASET_COLUMNS = `d.id, d.tenant_id, d.slug, d.title, d.description,
  d.keywords, d.categories, d.publisher, d.contact,
  d.bbox_xmin, d.bbox_ymin, d.bbox_xmax, d.bbox_ymax,
  d.temporal_start, d.temporal_end, l.layer_id, d.licence,
  d.update_frequency, d.formats, d.format, d.publication_date,
  d.modification_date, d.provenance, d.allowed_properties, d.status,
  d.version, d.published_at, d.withdrawn_at, d.created_at, d.updated_at`;

const DATASET_JOIN = `FROM open_data_datasets d
  JOIN open_data_dataset_layers l
    ON l.tenant_id = d.tenant_id AND l.dataset_id = d.id`;

interface OpenDataDatasetRow {
  id: string;
  tenant_id: string;
  slug: string;
  title: string;
  description: string | null;
  keywords: unknown;
  categories: unknown;
  publisher: string | null;
  contact: string | null;
  bbox_xmin: number | null;
  bbox_ymin: number | null;
  bbox_xmax: number | null;
  bbox_ymax: number | null;
  temporal_start: Date | null;
  temporal_end: Date | null;
  layer_id: string;
  licence: OpenDataDataset["licence"];
  update_frequency: OpenDataDataset["updateFrequency"];
  formats: unknown;
  format: OpenDataDataset["format"];
  publication_date: Date | null;
  modification_date: Date | null;
  provenance: unknown;
  allowed_properties: unknown;
  status: OpenDataPublicationState;
  version: number;
  published_at: Date | null;
  withdrawn_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function jsonParameter(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function mapDataset(row: OpenDataDatasetRow): OpenDataDataset {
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
  return {
    id: row.id,
    tenantId: row.tenant_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    keywords: openDataKeywordsSchema.parse(row.keywords),
    categories: openDataCategoriesSchema.parse(row.categories),
    publisher: row.publisher,
    contact: row.contact,
    spatialCoverage,
    temporalCoverage,
    layerId: row.layer_id,
    licence: row.licence,
    updateFrequency: row.update_frequency,
    formats: openDataDistributionFormatsSchema.parse(row.formats),
    format: row.format,
    publicationDate: iso(row.publication_date),
    modificationDate: iso(row.modification_date),
    provenance:
      row.provenance === null
        ? null
        : openDataProvenanceSchema.parse(row.provenance),
    allowedProperties: openDataPropertyAllowlistSchema.parse(
      row.allowed_properties,
    ),
    status: row.status,
    version: row.version,
    publishedAt: iso(row.published_at),
    withdrawnAt: iso(row.withdrawn_at),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function assertExpectedVersion(expectedVersion: number): void {
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new BadRequestError("expectedVersion must be a positive integer");
  }
}

function normalizeFormats(input: Pick<OpenDataDatasetInput, "formats" | "format">): {
  format: OpenDataDataset["format"];
  formats: OpenDataDataset["formats"];
} {
  const formats = input.formats ?? (["geojson"] as OpenDataDataset["formats"]);
  const format = input.format ?? formats[0]!;
  if (format !== formats[0]) {
    throw new BadRequestError("format must match the first formats entry");
  }
  return { format, formats };
}

async function selectDataset(
  client: PoolClient,
  datasetId: string,
  tenantId: string,
  lock = false,
): Promise<OpenDataDatasetRow | null> {
  const result = await client.query<OpenDataDatasetRow>(
    `SELECT ${DATASET_COLUMNS} ${DATASET_JOIN}
     WHERE d.id = $1 AND d.tenant_id = $2
     ${lock ? "FOR UPDATE OF d" : ""}`,
    [datasetId, tenantId],
  );
  return result.rows[0] ?? null;
}

async function requireDataset(
  client: PoolClient,
  datasetId: string,
  tenantId: string,
  lock = false,
): Promise<OpenDataDatasetRow> {
  const row = await selectDataset(client, datasetId, tenantId, lock);
  if (!row) throw new NotFoundError("Open data dataset not found");
  return row;
}

async function assertLayerOwned(
  client: PoolClient,
  tenantId: string,
  layerId: string,
): Promise<void> {
  const result = await client.query<{ id: string }>(
    "SELECT id FROM layers WHERE id = $1 AND tenant_id = $2",
    [layerId, tenantId],
  );
  if (!result.rows[0]) throw new NotFoundError("Layer not found");
}

async function assertLayerAvailable(
  client: PoolClient,
  tenantId: string,
  layerId: string,
  exceptDatasetId?: string,
): Promise<void> {
  const result = await client.query<{ dataset_id: string }>(
    `SELECT dataset_id FROM open_data_dataset_layers
     WHERE tenant_id = $1 AND layer_id = $2`,
    [tenantId, layerId],
  );
  const existing = result.rows[0];
  if (existing && existing.dataset_id !== exceptDatasetId) {
    throw new ConflictError("Layer already has an open data dataset");
  }
}

function databaseField(error: unknown, field: "code" | "constraint"): unknown {
  if (typeof error !== "object" || error === null || !(field in error)) {
    return undefined;
  }
  return Reflect.get(error, field) as unknown;
}

function rethrowWriteError(error: unknown): never {
  const code = databaseField(error, "code");
  const constraint = databaseField(error, "constraint");
  if (code === "23505") {
    if (constraint === "open_data_datasets_tenant_slug_unique") {
      throw new ConflictError("A dataset with this slug already exists");
    }
    if (constraint === "open_data_dataset_layers_tenant_layer_unique") {
      throw new ConflictError("Layer already has an open data dataset");
    }
    throw new ConflictError("Open data dataset conflicts with an existing record");
  }
  if (code === "23503") {
    throw new NotFoundError("Layer or dataset not found");
  }
  if (code === "23514") {
    throw new BadRequestError("Invalid open data dataset metadata");
  }
  throw error;
}

export async function createOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  input: OpenDataDatasetInput,
): Promise<OpenDataDataset> {
  const parsed = openDataDatasetInputSchema.parse(input);
  const normalized = normalizeFormats(parsed);
  try {
    return await withTenantTransaction(
      pool,
      tenantScope(context),
      async (client) => {
        await assertLayerOwned(client, context.tenantId, parsed.layerId);
        await assertLayerAvailable(client, context.tenantId, parsed.layerId);
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO open_data_datasets
             (tenant_id, slug, title, description, keywords, categories,
              publisher, contact, bbox_xmin, bbox_ymin, bbox_xmax, bbox_ymax,
              temporal_start, temporal_end, licence, update_frequency, formats,
              format, publication_date, modification_date, provenance,
              allowed_properties, created_by)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8,
                   $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb,
                   $18, $19, COALESCE($20::timestamptz, now()), $21::jsonb,
                   $22::jsonb, $23)
           RETURNING id`,
          [
            context.tenantId,
            parsed.slug,
            parsed.title,
            parsed.description ?? null,
            jsonParameter(parsed.keywords),
            jsonParameter(parsed.categories),
            parsed.publisher,
            parsed.contact,
            parsed.spatialCoverage?.[0] ?? null,
            parsed.spatialCoverage?.[1] ?? null,
            parsed.spatialCoverage?.[2] ?? null,
            parsed.spatialCoverage?.[3] ?? null,
            parsed.temporalCoverage?.start ?? null,
            parsed.temporalCoverage?.end ?? null,
            parsed.licence,
            parsed.updateFrequency,
            jsonParameter(normalized.formats),
            normalized.format,
            parsed.publicationDate,
            parsed.modificationDate,
            jsonParameter(parsed.provenance),
            jsonParameter(parsed.allowedProperties),
            context.userId,
          ],
        );
        const datasetId = inserted.rows[0]?.id;
        if (!datasetId) throw new Error("Dataset insert returned no row");
        await client.query(
          `INSERT INTO open_data_dataset_layers (tenant_id, dataset_id, layer_id)
           VALUES ($1, $2, $3)`,
          [context.tenantId, datasetId, parsed.layerId],
        );
        return mapDataset(
          await requireDataset(client, datasetId, context.tenantId),
        );
      },
    );
  } catch (error) {
    rethrowWriteError(error);
  }
}

export async function getStaffOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  datasetId: string,
): Promise<OpenDataDataset> {
  return withTenantTransaction(pool, tenantScope(context), async (client) =>
    mapDataset(await requireDataset(client, datasetId, context.tenantId)),
  );
}

/** Alias kept for callers that use the resource name without the staff prefix. */
export const getOpenDataDataset = getStaffOpenDataDataset;

/**
 * Staff preview is deliberately a read of the staff projection. It never
 * changes publication state and never selects raw layer feature properties.
 */
export async function previewOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  datasetId: string,
): Promise<OpenDataDataset> {
  return getStaffOpenDataDataset(pool, context, datasetId);
}

export async function updateOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  datasetId: string,
  input: OpenDataDatasetUpdateInput,
  expectedVersion: number,
): Promise<OpenDataDataset> {
  assertExpectedVersion(expectedVersion);
  const parsed = openDataDatasetUpdateSchema.parse(input);
  const hasFormats = input.formats !== undefined;
  const hasFormat = input.format !== undefined;
  const normalized = hasFormats || hasFormat
    ? normalizeFormats({
        formats: hasFormats
          ? parsed.formats
          : [input.format!],
        format: input.format,
      })
    : null;
  try {
    return await withTenantTransaction(
      pool,
      tenantScope(context),
      async (client) => {
        const current = await requireDataset(
          client,
          datasetId,
          context.tenantId,
          true,
        );
        if (current.version !== expectedVersion) {
          throw new ConflictError(
            "Open data dataset was modified by another request",
          );
        }
        if (input.slug !== undefined && parsed.slug !== current.slug) {
          throw new BadRequestError("Dataset slug is immutable");
        }

        const nextLayerId = parsed.layerId ?? current.layer_id;
        if (nextLayerId !== current.layer_id) {
          await assertLayerOwned(client, context.tenantId, nextLayerId);
          await assertLayerAvailable(
            client,
            context.tenantId,
            nextLayerId,
            datasetId,
          );
        }

        const sets: string[] = [];
        const values: unknown[] = [datasetId, context.tenantId, expectedVersion];
        let hasChanges = nextLayerId !== current.layer_id;
        const addValue = (column: string, value: unknown): void => {
          sets.push(`${column} = $${values.length + 1}`);
          values.push(value);
          hasChanges = true;
        };
        const addJson = (column: string, value: unknown): void => {
          sets.push(`${column} = $${values.length + 1}::jsonb`);
          values.push(jsonParameter(value));
          hasChanges = true;
        };

        if (input.title !== undefined) addValue("title", parsed.title);
        if (input.description !== undefined) {
          addValue("description", parsed.description ?? null);
        }
        if (input.keywords !== undefined) {
          addJson("keywords", parsed.keywords);
        }
        if (input.categories !== undefined) {
          addJson("categories", parsed.categories);
        }
        if (input.publisher !== undefined) addValue("publisher", parsed.publisher);
        if (input.contact !== undefined) addValue("contact", parsed.contact);
        if (input.spatialCoverage !== undefined) {
          addValue("bbox_xmin", parsed.spatialCoverage?.[0] ?? null);
          addValue("bbox_ymin", parsed.spatialCoverage?.[1] ?? null);
          addValue("bbox_xmax", parsed.spatialCoverage?.[2] ?? null);
          addValue("bbox_ymax", parsed.spatialCoverage?.[3] ?? null);
        }
        if (input.temporalCoverage !== undefined) {
          addValue("temporal_start", parsed.temporalCoverage?.start ?? null);
          addValue("temporal_end", parsed.temporalCoverage?.end ?? null);
        }
        if (input.licence !== undefined) addValue("licence", parsed.licence);
        if (input.updateFrequency !== undefined) {
          addValue("update_frequency", parsed.updateFrequency);
        }
        if (normalized) {
          addJson("formats", normalized.formats);
          addValue("format", normalized.format);
        }
        if (input.publicationDate !== undefined) {
          addValue("publication_date", parsed.publicationDate);
        }
        if (input.modificationDate !== undefined) {
          addValue("modification_date", parsed.modificationDate);
        }
        if (input.provenance !== undefined) {
          addJson("provenance", parsed.provenance);
        }
        if (input.allowedProperties !== undefined) {
          addJson("allowed_properties", parsed.allowedProperties);
        }
        if (!hasChanges) throw new ConflictError("No changes provided");
        if (input.modificationDate === undefined) {
          sets.push("modification_date = now()");
        }
        sets.push("version = version + 1", "updated_at = now()");
        const updated = await client.query<{ id: string }>(
          `UPDATE open_data_datasets
           SET ${sets.join(", ")}
           WHERE id = $1 AND tenant_id = $2 AND version = $3
           RETURNING id`,
          values,
        );
        if (!updated.rows[0]) {
          throw new ConflictError(
            "Open data dataset was modified by another request",
          );
        }
        if (nextLayerId !== current.layer_id) {
          const relation = await client.query<{ dataset_id: string }>(
            `UPDATE open_data_dataset_layers
             SET layer_id = $3, updated_at = now()
             WHERE tenant_id = $1 AND dataset_id = $2
             RETURNING dataset_id`,
            [context.tenantId, datasetId, nextLayerId],
          );
          if (!relation.rows[0]) {
            throw new NotFoundError("Open data dataset source not found");
          }
        }
        return mapDataset(
          await requireDataset(client, datasetId, context.tenantId),
        );
      },
    );
  } catch (error) {
    rethrowWriteError(error);
  }
}

export async function transitionOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  datasetId: string,
  transition: OpenDataDatasetTransition,
  expectedVersion: number,
): Promise<OpenDataDataset> {
  assertExpectedVersion(expectedVersion);
  const action =
    transition === "published"
      ? "publish"
      : transition === "withdrawn"
        ? "withdraw"
        : transition;
  if (action !== "publish" && action !== "withdraw") {
    throw new BadRequestError("Invalid dataset transition");
  }
  try {
    return await withTenantTransaction(
      pool,
      tenantScope(context),
      async (client) => {
        const current = await requireDataset(
          client,
          datasetId,
          context.tenantId,
          true,
        );
        if (current.version !== expectedVersion) {
          throw new ConflictError(
            "Open data dataset was modified by another request",
          );
        }
        const allowed =
          action === "publish"
            ? current.status === "draft" || current.status === "withdrawn"
            : current.status === "published";
        if (!allowed) {
          throw new ConflictError(
            `Cannot ${action} a dataset with status ${current.status}`,
          );
        }

        const updated = await client.query<{ id: string }>(
          action === "publish"
            ? `UPDATE open_data_datasets
               SET status = 'published', published_at = now(),
                   publication_date = COALESCE(publication_date, now()),
                   withdrawn_at = NULL, modification_date = now(),
                   version = version + 1, updated_at = now()
               WHERE id = $1 AND tenant_id = $2 AND version = $3
               RETURNING id`
            : `UPDATE open_data_datasets
               SET status = 'withdrawn', withdrawn_at = now(),
                   modification_date = now(), version = version + 1,
                   updated_at = now()
               WHERE id = $1 AND tenant_id = $2 AND version = $3
               RETURNING id`,
          [datasetId, context.tenantId, expectedVersion],
        );
        if (!updated.rows[0]) {
          throw new ConflictError(
            "Open data dataset was modified by another request",
          );
        }
        return mapDataset(
          await requireDataset(client, datasetId, context.tenantId),
        );
      },
    );
  } catch (error) {
    rethrowWriteError(error);
  }
}

export async function listStaffOpenDataDatasets(
  pool: Pool,
  context: TenantContext,
  query: OpenDataDatasetListQuery = {},
): Promise<OpenDataDatasetListResponse> {
  const limit = query.limit ?? OPEN_DATA_DEFAULT_LIST_LIMIT;
  const offset = query.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > OPEN_DATA_MAX_LIST_LIMIT) {
    throw new BadRequestError("Invalid list limit");
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new BadRequestError("Invalid list offset");
  }
  if (
    query.status !== undefined &&
    !OPEN_DATA_PUBLICATION_STATES.includes(query.status)
  ) {
    throw new BadRequestError("Invalid dataset status");
  }
  if (
    query.q !== undefined &&
    (typeof query.q !== "string" || query.q.length > 200)
  ) {
    throw new BadRequestError("Invalid dataset search");
  }

  return withTenantTransaction(pool, tenantScope(context), (client) => {
    const conditions = ["d.tenant_id = $1"];
    const values: unknown[] = [context.tenantId];
    if (query.status !== undefined) {
      values.push(query.status);
      conditions.push(`d.status = $${values.length}`);
    }
    if (query.q) {
      values.push(`%${query.q}%`);
      conditions.push(
        `(d.title ILIKE $${values.length} OR d.description ILIKE $${values.length} OR d.slug ILIKE $${values.length} OR d.publisher ILIKE $${values.length})`,
      );
    }
    const where = conditions.join(" AND ");
    return paginatedQuery<OpenDataDatasetRow, OpenDataDataset>(client, {
      countSql: `SELECT COUNT(*)::text AS count ${DATASET_JOIN} WHERE ${where}`,
      countParams: values,
      dataSql: `SELECT ${DATASET_COLUMNS} ${DATASET_JOIN}
                WHERE ${where}
                ORDER BY d.updated_at DESC, d.id DESC`,
      dataParams: values,
      params: { limit, offset },
      mapRow: mapDataset,
    });
  });
}
