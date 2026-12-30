import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateSupportPointRequest,
  PublicSupportPoint,
  SupportPoint,
  UpdateSupportPointRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";
import { buildSupportPointEvent } from "./events.ts";

const COLUMNS = `id, name, kind, address, contact, capacity, occupied_count,
                 allows_animals, supplies_note, fill_level_percent, active,
                 ST_X(geometry) AS lon, ST_Y(geometry) AS lat, version,
                 created_at, updated_at`;

interface SupportPointRow {
  id: string;
  name: string;
  kind: SupportPoint["kind"];
  address: string | null;
  contact: string | null;
  capacity: number | null;
  occupied_count: number;
  allows_animals: boolean;
  supplies_note: string | null;
  fill_level_percent: number | null;
  active: boolean;
  lon: number;
  lat: number;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapSupportPoint(row: SupportPointRow): SupportPoint {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    address: row.address,
    contact: row.contact,
    capacity: row.capacity,
    occupiedCount: row.occupied_count,
    allowsAnimals: row.allows_animals,
    suppliesNote: row.supplies_note,
    fillLevelPercent: row.fill_level_percent,
    active: row.active,
    lon: row.lon,
    lat: row.lat,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface SupportPointContext extends TenantContext {
  correlationId: string;
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listSupportPoints(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<SupportPoint>> {
  return withTenantTransaction(pool, tenantScope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM support_points
                 WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM support_points
                WHERE tenant_id = $1
                ORDER BY name ASC, id ASC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapSupportPoint,
    }),
  );
}

export async function createSupportPoint(
  pool: Pool,
  context: SupportPointContext,
  input: CreateSupportPointRequest,
): Promise<SupportPoint> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<SupportPointRow>(
      `INSERT INTO support_points
         (tenant_id, name, kind, address, contact, capacity, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5, $6,
               ST_SetSRID(ST_MakePoint($7, $8), 4326), $9)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.name,
        input.kind,
        input.address ?? null,
        input.contact ?? null,
        input.capacity ?? null,
        input.lon,
        input.lat,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Support point insert returned no row");
    const supportPoint = mapSupportPoint(row);
    const event = buildSupportPointEvent({
      eventType: "geospatial.support-point.created",
      tenantId: context.tenantId,
      actorId: context.userId,
      supportPoint,
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return supportPoint;
  });
}

export async function updateSupportPoint(
  pool: Pool,
  context: SupportPointContext,
  id: string,
  input: UpdateSupportPointRequest,
): Promise<SupportPoint> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const existing = await client.query<{ version: number }>(
      "SELECT version FROM support_points WHERE id = $1 AND tenant_id = $2",
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Support point not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Support point was modified by another request");
    }
    const result = await client.query<SupportPointRow>(
      `UPDATE support_points
       SET active = coalesce($3, active),
           capacity = CASE WHEN $8::boolean THEN $4 ELSE capacity END,
           contact = CASE WHEN $5::boolean THEN $6 ELSE contact END,
           occupied_count = coalesce($9, occupied_count),
           allows_animals = coalesce($10, allows_animals),
           supplies_note = CASE WHEN $11::boolean THEN $12 ELSE supplies_note END,
           fill_level_percent = CASE WHEN $13::boolean THEN $14 ELSE fill_level_percent END,
           version = version + 1,
           updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $7
       RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        input.active ?? null,
        input.capacity ?? null,
        input.contact !== undefined,
        input.contact ?? null,
        input.expectedVersion,
        input.capacity !== undefined,
        input.occupiedCount ?? null,
        input.allowsAnimals ?? null,
        input.suppliesNote !== undefined,
        input.suppliesNote ?? null,
        input.fillLevelPercent !== undefined,
        input.fillLevelPercent ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Support point was modified by another request");
    const supportPoint = mapSupportPoint(row);
    const event = buildSupportPointEvent({
      eventType: "geospatial.support-point.updated",
      tenantId: context.tenantId,
      actorId: context.userId,
      supportPoint,
      correlationId: context.correlationId,
    });
    await client.query(
      "INSERT INTO outbox (tenant_id, event_type, payload) VALUES ($1, $2, $3)",
      [context.tenantId, event.eventType, event],
    );
    return supportPoint;
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by the
 * caller; inactive points and contacts are never exposed.
 */
export async function listPublicSupportPoints(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicSupportPoint>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery<
        {
          id: string;
          name: string;
          kind: PublicSupportPoint["kind"];
          address: string | null;
          capacity: number | null;
          occupied_count: number;
          allows_animals: boolean;
          fill_level_percent: number | null;
          lon: number;
          lat: number;
        },
        PublicSupportPoint
      >(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM support_points
                   WHERE tenant_id = $1 AND active = true`,
        countParams: [tenantId],
        dataSql: `SELECT id, name, kind, address, capacity, occupied_count,
                         allows_animals, fill_level_percent,
                         ST_X(geometry) AS lon, ST_Y(geometry) AS lat
                  FROM support_points
                  WHERE tenant_id = $1 AND active = true
                  ORDER BY kind ASC, name ASC, id ASC`,
        dataParams: [tenantId],
        params,
        mapRow: (row) => ({
          id: row.id,
          name: row.name,
          kind: row.kind,
          address: row.address,
          capacity: row.capacity,
          occupiedCount: row.occupied_count,
          allowsAnimals: row.allows_animals,
          fillLevelPercent: row.fill_level_percent,
          lon: row.lon,
          lat: row.lat,
        }),
      }),
  );
}
