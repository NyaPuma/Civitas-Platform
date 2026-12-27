import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  ArchiveBusinessListingRequest,
  BusinessCategory,
  BusinessListing,
  BusinessStatus,
  CreateBusinessListingRequest,
  PublicBusinessListing,
  PublishBusinessListingRequest,
  UpdateBusinessListingRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, name, category, description, address, parish, phone, email,
                 website, ST_X(geometry) AS lon, ST_Y(geometry) AS lat,
                 status, publish_at, version, created_at, updated_at`;

interface BusinessListingRow {
  id: string;
  name: string;
  category: BusinessCategory;
  description: string;
  address: string | null;
  parish: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  lon: number;
  lat: number;
  status: BusinessStatus;
  publish_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapListing(row: BusinessListingRow): BusinessListing {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description,
    address: row.address,
    parish: row.parish,
    phone: row.phone,
    email: row.email,
    website: row.website,
    lon: row.lon,
    lat: row.lat,
    status: row.status,
    publishAt: row.publish_at ? row.publish_at.toISOString() : null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listBusinessListings(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<BusinessListing>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM business_listings
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM business_listings
                WHERE tenant_id = $1
                ORDER BY created_at DESC, id DESC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapListing,
    }),
  );
}

export async function getBusinessListing(
  pool: Pool,
  context: TenantContext,
  id: string,
): Promise<BusinessListing> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<BusinessListingRow>(
      `SELECT ${COLUMNS} FROM business_listings
       WHERE id = $1 AND tenant_id = $2`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Business listing not found");
    return mapListing(row);
  });
}

export async function createBusinessListing(
  pool: Pool,
  context: TenantContext,
  input: CreateBusinessListingRequest,
): Promise<BusinessListing> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<BusinessListingRow>(
      `INSERT INTO business_listings
         (tenant_id, name, category, description, address, parish, phone, email,
          website, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               ST_SetSRID(ST_MakePoint($10, $11), 4326), $12)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.name,
        input.category,
        input.description,
        input.address ?? null,
        input.parish ?? null,
        input.phone ?? null,
        input.email || null,
        input.website || null,
        input.lon,
        input.lat,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Business listing insert returned no row");
    return mapListing(row);
  });
}

export async function updateBusinessListing(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateBusinessListingRequest,
): Promise<BusinessListing> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: BusinessStatus;
    }>(
      `SELECT version, status FROM business_listings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Business listing not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Listing was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft listings can be edited");
    }

    const sets: string[] = [];
    const values: unknown[] = [id, context.tenantId];
    const fieldMap: Array<[keyof UpdateBusinessListingRequest, string]> = [
      ["name", "name"],
      ["category", "category"],
      ["description", "description"],
      ["address", "address"],
      ["parish", "parish"],
      ["phone", "phone"],
      ["email", "email"],
      ["website", "website"],
    ];
    for (const [inputKey, column] of fieldMap) {
      const value = input[inputKey];
      if (value !== undefined) {
        sets.push(`${column} = $${values.length + 1}`);
        values.push(value || null);
      }
    }
    if (input.lon !== undefined && input.lat !== undefined) {
      sets.push(
        `geometry = ST_SetSRID(ST_MakePoint($${values.length + 1}, $${values.length + 2}), 4326)`,
      );
      values.push(input.lon, input.lat);
    }
    if (sets.length === 0) {
      throw new ConflictError("No changes provided");
    }
    sets.push(`version = version + 1`);
    sets.push(`updated_at = now()`);

    const result = await client.query<BusinessListingRow>(
      `UPDATE business_listings
       SET ${sets.join(", ")}
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      values,
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Listing was modified by another request");
    return mapListing(row);
  });
}

export async function publishBusinessListing(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: PublishBusinessListingRequest,
): Promise<BusinessListing> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: BusinessStatus;
    }>(
      `SELECT version, status FROM business_listings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Business listing not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Listing was modified by another request");
    }
    if (current.status !== "draft") {
      throw new ConflictError("Only draft listings can be published");
    }

    const result = await client.query<BusinessListingRow>(
      `UPDATE business_listings
       SET status = 'published', publish_at = now(), version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Listing was modified by another request");
    return mapListing(row);
  });
}

export async function archiveBusinessListing(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: ArchiveBusinessListingRequest,
): Promise<BusinessListing> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{
      version: number;
      status: BusinessStatus;
    }>(
      `SELECT version, status FROM business_listings
       WHERE id = $1 AND tenant_id = $2
       FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Business listing not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Listing was modified by another request");
    }
    if (current.status !== "published") {
      throw new ConflictError("Only published listings can be archived");
    }

    const result = await client.query<BusinessListingRow>(
      `UPDATE business_listings
       SET status = 'archived', version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2
       RETURNING ${COLUMNS}`,
      [id, context.tenantId],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Listing was modified by another request");
    return mapListing(row);
  });
}

export interface PublicListingFilters {
  q?: string;
  category?: BusinessCategory;
  parish?: string;
}

/**
 * Public read path: no credential. The tenant is resolved from the host by
 * the caller; only published listings are returned. Supports text search,
 * category and parish filters.
 */
export async function listPublicBusinessListings(
  pool: Pool,
  tenantId: string,
  filters: PublicListingFilters = {},
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicBusinessListing>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) => {
      const conditions = [
        "tenant_id = $1",
        "status = 'published'",
      ];
      const values: unknown[] = [tenantId];

      if (filters.q) {
        values.push(`%${filters.q}%`);
        conditions.push(
          `(name ILIKE $${values.length} OR description ILIKE $${values.length})`,
        );
      }
      if (filters.category) {
        values.push(filters.category);
        conditions.push(`category = $${values.length}`);
      }
      if (filters.parish) {
        values.push(filters.parish);
        conditions.push(`parish = $${values.length}`);
      }

      const whereClause = conditions.join(" AND ");

      return paginatedQuery<
        {
          id: string;
          name: string;
          category: BusinessCategory;
          description: string;
          address: string | null;
          parish: string | null;
          phone: string | null;
          email: string | null;
          website: string | null;
          lon: number;
          lat: number;
        },
        PublicBusinessListing
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM business_listings
                   WHERE ${whereClause}`,
        countParams: values,
        dataSql: `SELECT id, name, category, description, address, parish, phone, email,
                         website, ST_X(geometry) AS lon, ST_Y(geometry) AS lat
                  FROM business_listings
                  WHERE ${whereClause}
                  ORDER BY publish_at DESC, name ASC`,
        dataParams: values,
        params,
        mapRow: (row) => ({
          id: row.id,
          name: row.name,
          category: row.category,
          description: row.description,
          address: row.address,
          parish: row.parish,
          phone: row.phone,
          email: row.email,
          website: row.website,
          lon: row.lon,
          lat: row.lat,
        }),
      });
    },
  );
}

export async function getPublicBusinessListing(
  pool: Pool,
  tenantId: string,
  id: string,
): Promise<PublicBusinessListing> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{
        id: string;
        name: string;
        category: BusinessCategory;
        description: string;
        address: string | null;
        parish: string | null;
        phone: string | null;
        email: string | null;
        website: string | null;
        lon: number;
        lat: number;
      }>(
        `SELECT id, name, category, description, address, parish, phone, email,
                website, ST_X(geometry) AS lon, ST_Y(geometry) AS lat
         FROM business_listings
         WHERE id = $1
           AND tenant_id = $2
           AND status = 'published'`,
        [id, tenantId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Business listing not found");
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        description: row.description,
        address: row.address,
        parish: row.parish,
        phone: row.phone,
        email: row.email,
        website: row.website,
        lon: row.lon,
        lat: row.lat,
      };
    },
  );
}
