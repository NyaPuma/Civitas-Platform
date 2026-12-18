import type { Pool } from "@civitas/db";
import { SYSTEM_ACTOR_ID, withTenantTransaction } from "@civitas/db";
import type {
  CreateSupportPointRequest,
  PublicSupportPoint,
  SupportPoint,
  UpdateSupportPointRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

const COLUMNS = `id, name, kind, address, contact, capacity, active,
                 ST_X(geometry) AS lon, ST_Y(geometry) AS lat, version,
                 created_at, updated_at`;

interface SupportPointRow {
  id: string;
  name: string;
  kind: SupportPoint["kind"];
  address: string | null;
  contact: string | null;
  capacity: number | null;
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
    active: row.active,
    lon: row.lon,
    lat: row.lat,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function tenantScope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

export async function listSupportPoints(
  pool: Pool,
  context: TenantContext,
): Promise<SupportPoint[]> {
  return withTenantTransaction(pool, tenantScope(context), async (client) => {
    const result = await client.query<SupportPointRow>(
      `SELECT ${COLUMNS} FROM support_points
       WHERE tenant_id = $1
       ORDER BY name ASC, id ASC
       LIMIT 500`,
      [context.tenantId],
    );
    return result.rows.map(mapSupportPoint);
  });
}

export async function createSupportPoint(
  pool: Pool,
  context: TenantContext,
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
    return mapSupportPoint(row);
  });
}

export async function updateSupportPoint(
  pool: Pool,
  context: TenantContext,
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
           capacity = coalesce($4, capacity),
           contact = CASE WHEN $5::boolean THEN $6 ELSE contact END,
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
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Support point was modified by another request");
    return mapSupportPoint(row);
  });
}

/**
 * Public read path: no credential. The tenant is resolved from the host by the
 * caller; inactive points and contacts are never exposed.
 */
export async function listPublicSupportPoints(
  pool: Pool,
  tenantId: string,
): Promise<PublicSupportPoint[]> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: SYSTEM_ACTOR_ID },
    async (client) => {
      const result = await client.query<{
        id: string;
        name: string;
        kind: PublicSupportPoint["kind"];
        address: string | null;
        capacity: number | null;
        lon: number;
        lat: number;
      }>(
        `SELECT id, name, kind, address, capacity,
                ST_X(geometry) AS lon, ST_Y(geometry) AS lat
         FROM support_points
         WHERE tenant_id = $1 AND active = true
         ORDER BY kind ASC, name ASC, id ASC
         LIMIT 500`,
        [tenantId],
      );
      return result.rows;
    },
  );
}
