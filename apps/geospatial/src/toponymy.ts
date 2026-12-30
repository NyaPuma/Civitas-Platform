import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateToponymRequest,
  PublicToponym,
  Toponym,
  UpdateToponymRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, street_name, parish, postal_code, previous_names, notes, version, created_at, updated_at`;

interface ToponymRow {
  id: string;
  street_name: string;
  parish: string;
  postal_code: string | null;
  previous_names: unknown;
  notes: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function mapToponym(row: ToponymRow): Toponym {
  return {
    id: row.id,
    streetName: row.street_name,
    parish: row.parish,
    postalCode: row.postal_code,
    previousNames: stringArray(row.previous_names),
    notes: row.notes,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listToponyms(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
  query?: string,
): Promise<PaginatedResult<Toponym>> {
  const term = query?.trim() ? `%${query.trim()}%` : null;
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM toponyms
                 WHERE tenant_id = $1
                   AND ($2::text IS NULL OR street_name ILIKE $2 OR parish ILIKE $2)`,
      countParams: [context.tenantId, term],
      dataSql: `SELECT ${COLUMNS} FROM toponyms
                WHERE tenant_id = $1
                  AND ($2::text IS NULL OR street_name ILIKE $2 OR parish ILIKE $2)
                ORDER BY lower(street_name), id`,
      dataParams: [context.tenantId, term],
      params,
      mapRow: mapToponym,
    }),
  );
}

export async function createToponym(
  pool: Pool,
  context: TenantContext,
  input: CreateToponymRequest,
): Promise<Toponym> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ToponymRow>(
      `INSERT INTO toponyms (tenant_id, street_name, parish, postal_code, previous_names, notes, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.streetName,
        input.parish,
        input.postalCode ?? null,
        JSON.stringify(input.previousNames),
        input.notes ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Toponym insert returned no row");
    return mapToponym(row);
  });
}

export async function updateToponym(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateToponymRequest,
): Promise<Toponym> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const existing = await client.query<ToponymRow>(
      `SELECT ${COLUMNS} FROM toponyms WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Toponym not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Toponym was modified by another request");
    }
    const result = await client.query<ToponymRow>(
      `UPDATE toponyms
       SET street_name = $3, parish = $4,
           postal_code = CASE WHEN $5::boolean THEN $6 ELSE postal_code END,
           previous_names = $7::jsonb,
           notes = CASE WHEN $8::boolean THEN $9 ELSE notes END,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        input.streetName ?? current.street_name,
        input.parish ?? current.parish,
        input.postalCode !== undefined,
        input.postalCode ?? null,
        JSON.stringify(input.previousNames ?? stringArray(current.previous_names)),
        input.notes !== undefined,
        input.notes ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Toponym was modified by another request");
    return mapToponym(row);
  });
}

export async function listPublicToponyms(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
  query?: string,
): Promise<PaginatedResult<PublicToponym>> {
  const term = query?.trim() ? `%${query.trim()}%` : null;
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<ToponymRow, PublicToponym>(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM toponyms
                   WHERE tenant_id = $1
                     AND ($2::text IS NULL OR street_name ILIKE $2 OR parish ILIKE $2)`,
        countParams: [tenantId, term],
        dataSql: `SELECT ${COLUMNS} FROM toponyms
                  WHERE tenant_id = $1
                    AND ($2::text IS NULL OR street_name ILIKE $2 OR parish ILIKE $2)
                  ORDER BY lower(street_name), id`,
        dataParams: [tenantId, term],
        params,
        mapRow: (row) => {
          const toponym = mapToponym(row);
          return {
            id: toponym.id,
            streetName: toponym.streetName,
            parish: toponym.parish,
            postalCode: toponym.postalCode,
            previousNames: toponym.previousNames,
            version: toponym.version,
            createdAt: toponym.createdAt,
          };
        },
      }),
  );
}
