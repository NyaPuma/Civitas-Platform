import type { Pool, PoolClient } from "@civitas/db";
import {
  paginatedQuery,
  withTenantTransaction,
} from "@civitas/db";
import {
  OPEN_DATA_DEFAULT_LIST_LIMIT,
  OPEN_DATA_MAX_LIST_LIMIT,
  OPEN_DATA_PUBLICATION_STATES,
  openDataDatasetInputSchema,
  openDataPropertyAllowlistSchema,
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
  l.layer_id, d.licence, d.update_frequency, d.format, d.allowed_properties,
  d.status, d.version, d.published_at, d.withdrawn_at, d.created_at, d.updated_at`;

const DATASET_JOIN = `FROM open_data_datasets d
  JOIN open_data_dataset_layers l
    ON l.tenant_id = d.tenant_id AND l.dataset_id = d.id`;

interface OpenDataDatasetRow {
  id: string;
  tenant_id: string;
  slug: string;
  title: string;
  description: string | null;
  layer_id: string;
  licence: OpenDataDataset["licence"];
  update_frequency: OpenDataDataset["updateFrequency"];
  format: OpenDataDataset["format"];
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

function mapDataset(row: OpenDataDatasetRow): OpenDataDataset {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    layerId: row.layer_id,
    licence: row.licence,
    updateFrequency: row.update_frequency,
    format: row.format,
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
  throw error;
}

export async function createOpenDataDataset(
  pool: Pool,
  context: TenantContext,
  input: OpenDataDatasetInput,
): Promise<OpenDataDataset> {
  const parsed = openDataDatasetInputSchema.parse(input);
  try {
    return await withTenantTransaction(
      pool,
      tenantScope(context),
      async (client) => {
        await assertLayerOwned(client, context.tenantId, parsed.layerId);
        await assertLayerAvailable(client, context.tenantId, parsed.layerId);
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO open_data_datasets
             (tenant_id, slug, title, description, licence, update_frequency,
              format, allowed_properties, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
           RETURNING id`,
          [
            context.tenantId,
            parsed.slug,
            parsed.title,
            parsed.description ?? null,
            parsed.licence,
            parsed.updateFrequency,
            parsed.format,
            JSON.stringify(parsed.allowedProperties),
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
    mapDataset(
      await requireDataset(client, datasetId, context.tenantId),
    ),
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
  const parsed = openDataDatasetInputSchema.partial().parse(input);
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
        if (parsed.slug !== undefined && parsed.slug !== current.slug) {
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
        const fields = [
          ["title", "title"],
          ["description", "description"],
          ["licence", "licence"],
          ["updateFrequency", "update_frequency"],
          ["format", "format"],
        ] as const;
        for (const [inputKey, column] of fields) {
          const value = parsed[inputKey];
          if (value !== undefined) {
            sets.push(`${column} = $${values.length + 1}`);
            values.push(value);
          }
        }
        if (parsed.allowedProperties !== undefined) {
          sets.push(`allowed_properties = $${values.length + 1}::jsonb`);
          values.push(JSON.stringify(parsed.allowedProperties));
        }
        if (sets.length === 0 && nextLayerId === current.layer_id) {
          throw new ConflictError("No changes provided");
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
               SET status = 'published', published_at = now(), withdrawn_at = NULL,
                   version = version + 1, updated_at = now()
               WHERE id = $1 AND tenant_id = $2 AND version = $3
               RETURNING id`
            : `UPDATE open_data_datasets
               SET status = 'withdrawn', withdrawn_at = now(),
                   version = version + 1, updated_at = now()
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
        `(d.title ILIKE $${values.length} OR d.description ILIKE $${values.length} OR d.slug ILIKE $${values.length})`,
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
