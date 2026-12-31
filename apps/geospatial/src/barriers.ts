import type { Pool } from "@civitas/db";
import {
  SYSTEM_ACTOR_ID,
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  Barrier,
  CreateBarrierRequest,
  UpdateBarrierRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, kind, label, parish, ST_X(geometry) AS lon, ST_Y(geometry) AS lat,
                  status, notes, version, created_at, updated_at`;

interface BarrierRow {
  id: string;
  kind: Barrier["kind"];
  label: string;
  parish: string | null;
  lon: number;
  lat: number;
  status: Barrier["status"];
  notes: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapBarrier(row: BarrierRow): Barrier {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    parish: row.parish,
    lon: row.lon,
    lat: row.lat,
    status: row.status,
    notes: row.notes,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function createBarrier(
  pool: Pool,
  context: TenantContext,
  input: CreateBarrierRequest,
): Promise<Barrier> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<BarrierRow>(
      `INSERT INTO accessibility_barriers
         (tenant_id, kind, label, parish, geometry, status, notes, created_by)
       VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5::float8, $6::float8), 4326), $7, $8, $9)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.kind,
        input.label,
        input.parish ?? null,
        input.lon,
        input.lat,
        input.status,
        input.notes ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Barrier insert returned no row");
    return mapBarrier(row);
  });
}

export async function listBarriers(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Barrier>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM accessibility_barriers WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM accessibility_barriers
                WHERE tenant_id = $1 ORDER BY label, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapBarrier,
    }),
  );
}

export async function listPublicBarriers(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<Barrier>> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    (client) =>
      paginatedQuery(client, {
        countSql: `SELECT COUNT(*)::text AS count FROM accessibility_barriers WHERE tenant_id = $1`,
        countParams: [tenantId],
        dataSql: `SELECT ${COLUMNS} FROM accessibility_barriers
                  WHERE tenant_id = $1 ORDER BY label, id`,
        dataParams: [tenantId],
        params,
        mapRow: mapBarrier,
      }),
  );
}

export async function updateBarrier(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateBarrierRequest,
): Promise<Barrier> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<BarrierRow>(
      `UPDATE accessibility_barriers
       SET status = $3, version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 AND version = $4
       RETURNING ${COLUMNS}`,
      [id, context.tenantId, input.status, input.expectedVersion],
    );
    const row = result.rows[0];
    if (!row) {
      const exists = await client.query(
        "SELECT 1 FROM accessibility_barriers WHERE id = $1 AND tenant_id = $2",
        [id, context.tenantId],
      );
      if (!exists.rows[0]) throw new NotFoundError("Barrier not found");
      throw new ConflictError("Barrier was modified by another request");
    }
    return mapBarrier(row);
  });
}
