import type { Pool } from "@civitas/db";
import {
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateLandParcelRequest,
  LandParcel,
  UpdateLandParcelRequest,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@civitas/service-kit";

const COLUMNS = `id, label, parish, owner_type, encumbrances, lease_note,
                  conservation_status,
                  ST_Area(ST_Transform(geometry, 3763)) AS area_m2,
                  version, created_at, updated_at`;

interface ParcelRow {
  id: string;
  label: string;
  parish: string | null;
  owner_type: LandParcel["ownerType"];
  encumbrances: string | null;
  lease_note: string | null;
  conservation_status: LandParcel["conservationStatus"];
  area_m2: number | string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function mapParcel(row: ParcelRow): LandParcel {
  return {
    id: row.id,
    label: row.label,
    parish: row.parish,
    ownerType: row.owner_type,
    encumbrances: row.encumbrances,
    leaseNote: row.lease_note,
    conservationStatus: row.conservation_status,
    areaSquareMetres: Number(row.area_m2),
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function assertPolygon(input: CreateLandParcelRequest): void {
  const ring = input.geometry.coordinates[0];
  if (!ring || ring.length < 4) {
    throw new BadRequestError("Polygon exterior ring needs at least 4 positions");
  }
  for (const ringPart of input.geometry.coordinates) {
    for (const position of ringPart) {
      const [lon, lat] = position;
      if (
        lon === undefined ||
        lat === undefined ||
        lon < -180 ||
        lon > 180 ||
        lat < -90 ||
        lat > 90
      ) {
        throw new BadRequestError("Polygon coordinate out of range");
      }
    }
  }
}

export async function createLandParcel(
  pool: Pool,
  context: TenantContext,
  input: CreateLandParcelRequest,
): Promise<LandParcel> {
  assertPolygon(input);
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<ParcelRow>(
      `INSERT INTO land_parcels
         (tenant_id, label, parish, owner_type, encumbrances, lease_note, conservation_status, geometry, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7,
               ST_GeomFromGeoJSON($8), $9)
       RETURNING ${COLUMNS}`,
      [
        context.tenantId,
        input.label,
        input.parish ?? null,
        input.ownerType,
        input.encumbrances ?? null,
        input.leaseNote ?? null,
        input.conservationStatus,
        JSON.stringify(input.geometry),
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new BadRequestError("Invalid parcel geometry");
    return mapParcel(row);
  });
}

export async function listLandParcels(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<LandParcel>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM land_parcels WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${COLUMNS} FROM land_parcels
                WHERE tenant_id = $1 ORDER BY label, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapParcel,
    }),
  );
}

export async function updateLandParcel(
  pool: Pool,
  context: TenantContext,
  id: string,
  input: UpdateLandParcelRequest,
): Promise<LandParcel> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const existing = await client.query<ParcelRow>(
      `SELECT ${COLUMNS} FROM land_parcels WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [id, context.tenantId],
    );
    const current = existing.rows[0];
    if (!current) throw new NotFoundError("Land parcel not found");
    if (current.version !== input.expectedVersion) {
      throw new ConflictError("Land parcel was modified by another request");
    }
    const result = await client.query<ParcelRow>(
      `UPDATE land_parcels
       SET label = $3,
           parish = CASE WHEN $4::boolean THEN $5 ELSE parish END,
           owner_type = $6,
           encumbrances = CASE WHEN $7::boolean THEN $8 ELSE encumbrances END,
           lease_note = CASE WHEN $9::boolean THEN $10 ELSE lease_note END,
           conservation_status = $11,
           version = version + 1, updated_at = now()
       WHERE id = $1 AND tenant_id = $2 RETURNING ${COLUMNS}`,
      [
        id,
        context.tenantId,
        input.label ?? current.label,
        input.parish !== undefined,
        input.parish ?? null,
        input.ownerType ?? current.owner_type,
        input.encumbrances !== undefined,
        input.encumbrances ?? null,
        input.leaseNote !== undefined,
        input.leaseNote ?? null,
        input.conservationStatus ?? current.conservation_status,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new ConflictError("Land parcel was modified by another request");
    return mapParcel(row);
  });
}
