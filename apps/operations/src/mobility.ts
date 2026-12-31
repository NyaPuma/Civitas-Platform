import { randomBytes } from "node:crypto";
import type { Pool } from "@civitas/db";
import {
  withTenantTransaction,
  paginatedQuery,
  type PaginatedResult,
  type ListParams,
} from "@civitas/db";
import type {
  CreateLightingAssetRequest,
  CreateParkingPermitRequest,
  CreatePublicWorkRequest,
  CreateSchoolRouteRequest,
  CreateSpaceLicenceRequest,
  CreatePublicWorkResponse,
  LightingAsset,
  ParkingPermit,
  PublicSpaceLicence,
  PublicWork,
  SchoolRoute,
  SpaceLicence,
} from "@civitas/contracts";
import type { TenantContext } from "@civitas/tenancy";
import { ConflictError, NotFoundError } from "@civitas/service-kit";

function scope(context: TenantContext) {
  return { tenantId: context.tenantId, actorId: context.userId };
}

// ─── Parking permits ─────────────────────────────────────────────────────────

const PERMIT_COLUMNS = `id, holder_name, plate, zone_label, valid_from, valid_to, status, created_at`;

interface PermitRow {
  id: string;
  holder_name: string;
  plate: string;
  zone_label: string;
  valid_from: string;
  valid_to: string;
  status: ParkingPermit["status"];
  created_at: Date;
}

function mapPermit(row: PermitRow): ParkingPermit {
  return {
    id: row.id,
    holderName: row.holder_name,
    plate: row.plate,
    zoneLabel: row.zone_label,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createParkingPermit(
  pool: Pool,
  context: TenantContext,
  input: CreateParkingPermitRequest,
): Promise<ParkingPermit> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<PermitRow>(
      `INSERT INTO parking_permits (tenant_id, holder_name, plate, zone_label, valid_from, valid_to, created_by)
       VALUES ($1, $2, $3, $4, $5::date, $6::date, $7) RETURNING ${PERMIT_COLUMNS}`,
      [
        context.tenantId,
        input.holderName,
        input.plate.toUpperCase(),
        input.zoneLabel,
        input.validFrom,
        input.validTo,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Permit insert returned no row");
    return mapPermit(row);
  });
}

export async function listParkingPermits(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<ParkingPermit>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM parking_permits WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${PERMIT_COLUMNS} FROM parking_permits
                WHERE tenant_id = $1 ORDER BY valid_to ASC, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapPermit,
    }),
  );
}

// ─── School routes ───────────────────────────────────────────────────────────

const SCHOOL_ROUTE_COLUMNS = `id, label, stops_note, accessible, operator_label, created_at`;

interface SchoolRouteRow {
  id: string;
  label: string;
  stops_note: string;
  accessible: boolean;
  operator_label: string | null;
  created_at: Date;
}

function mapSchoolRoute(row: SchoolRouteRow): SchoolRoute {
  return {
    id: row.id,
    label: row.label,
    stopsNote: row.stops_note,
    accessible: row.accessible,
    operatorLabel: row.operator_label,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createSchoolRoute(
  pool: Pool,
  context: TenantContext,
  input: CreateSchoolRouteRequest,
): Promise<SchoolRoute> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<SchoolRouteRow>(
      `INSERT INTO school_routes (tenant_id, label, stops_note, accessible, operator_label, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${SCHOOL_ROUTE_COLUMNS}`,
      [
        context.tenantId,
        input.label,
        input.stopsNote,
        input.accessible,
        input.operatorLabel ?? null,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("School route insert returned no row");
    return mapSchoolRoute(row);
  });
}

export async function listSchoolRoutes(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<SchoolRoute>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM school_routes WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${SCHOOL_ROUTE_COLUMNS} FROM school_routes
                WHERE tenant_id = $1 ORDER BY label, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapSchoolRoute,
    }),
  );
}

// ─── Public works coordination ───────────────────────────────────────────────

const WORK_COLUMNS = `id, title, street_label, utility, promoter, starts_on, ends_on, status, created_at`;

interface WorkRow {
  id: string;
  title: string;
  street_label: string;
  utility: PublicWork["utility"];
  promoter: string | null;
  starts_on: string;
  ends_on: string;
  status: PublicWork["status"];
  created_at: Date;
}

function mapWork(row: WorkRow): PublicWork {
  return {
    id: row.id,
    title: row.title,
    streetLabel: row.street_label,
    utility: row.utility,
    promoter: row.promoter,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * Create a public work and report same-street works whose windows overlap —
 * the coordination signal that prevents repeat openings of the same street.
 */
export async function createPublicWork(
  pool: Pool,
  context: TenantContext,
  input: CreatePublicWorkRequest,
): Promise<CreatePublicWorkResponse> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<WorkRow>(
      `INSERT INTO public_works (tenant_id, title, street_label, utility, promoter, starts_on, ends_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8) RETURNING ${WORK_COLUMNS}`,
      [
        context.tenantId,
        input.title,
        input.streetLabel,
        input.utility,
        input.promoter ?? null,
        input.startsOn,
        input.endsOn,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Public work insert returned no row");
    const overlaps = await client.query<WorkRow>(
      `SELECT ${WORK_COLUMNS} FROM public_works
       WHERE tenant_id = $1 AND id <> $2 AND status <> 'cancelled'
         AND lower(street_label) = lower($3)
         AND starts_on <= $5::date AND ends_on >= $4::date
       ORDER BY starts_on, id`,
      [context.tenantId, row.id, input.streetLabel, input.startsOn, input.endsOn],
    );
    return { ...mapWork(row), overlaps: overlaps.rows.map(mapWork) };
  });
}

export async function listPublicWorks(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicWork>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM public_works WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${WORK_COLUMNS} FROM public_works
                WHERE tenant_id = $1 ORDER BY starts_on ASC, id ASC`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapWork,
    }),
  );
}

// ─── Space occupancy licences ────────────────────────────────────────────────

const LICENCE_COLUMNS = `id, code, holder_name, kind, location_label, valid_from, valid_to, status, created_at`;

interface LicenceRow {
  id: string;
  code: string;
  holder_name: string;
  kind: SpaceLicence["kind"];
  location_label: string;
  valid_from: string;
  valid_to: string;
  status: SpaceLicence["status"];
  created_at: Date;
}

function mapLicence(row: LicenceRow): SpaceLicence {
  return {
    id: row.id,
    code: row.code,
    holderName: row.holder_name,
    kind: row.kind,
    locationLabel: row.location_label,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

export function generateLicenceCode(): string {
  return `LIC-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function createSpaceLicence(
  pool: Pool,
  context: TenantContext,
  input: CreateSpaceLicenceRequest,
): Promise<SpaceLicence> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await client.query<LicenceRow>(
          `INSERT INTO space_licences
             (tenant_id, code, holder_name, kind, location_label, valid_from, valid_to, created_by)
           VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8) RETURNING ${LICENCE_COLUMNS}`,
          [
            context.tenantId,
            generateLicenceCode(),
            input.holderName,
            input.kind,
            input.locationLabel,
            input.validFrom,
            input.validTo,
            context.userId,
          ],
        );
        const row = result.rows[0];
        if (row) return mapLicence(row);
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505" &&
          attempt < 2
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictError("Could not allocate a licence code");
  });
}

export async function listSpaceLicences(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<SpaceLicence>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM space_licences WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${LICENCE_COLUMNS} FROM space_licences
                WHERE tenant_id = $1 ORDER BY valid_to ASC, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapLicence,
    }),
  );
}

/** Public verification by code: existence/status only, never the holder name. */
export async function getPublicSpaceLicence(
  pool: Pool,
  tenantId: string,
  code: string,
): Promise<PublicSpaceLicence> {
  return withTenantTransaction(
    pool,
    { tenantId, actorId: "00000000-0000-4000-8000-000000000000" },
    async (client) => {
      const result = await client.query<LicenceRow>(
        `SELECT ${LICENCE_COLUMNS} FROM space_licences
         WHERE tenant_id = $1 AND code = $2`,
        [tenantId, code.trim().toUpperCase()],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError("Licence not found");
      return {
        code: row.code,
        kind: row.kind,
        locationLabel: row.location_label,
        validFrom: row.valid_from,
        validTo: row.valid_to,
        status: row.status,
      };
    },
  );
}

// ─── Lighting assets ─────────────────────────────────────────────────────────

const LIGHTING_COLUMNS = `id, kind, label, parish, ST_X(geometry) AS geometry_lon,
                           ST_Y(geometry) AS geometry_lat, status, created_at, updated_at`;

interface LightingRow {
  id: string;
  kind: LightingAsset["kind"];
  label: string;
  parish: string | null;
  geometry_lon: number | null;
  geometry_lat: number | null;
  status: LightingAsset["status"];
  created_at: Date;
  updated_at: Date;
}

function mapLighting(row: LightingRow): LightingAsset {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    parish: row.parish,
    geometry:
      row.geometry_lon !== null && row.geometry_lat !== null
        ? { lon: row.geometry_lon, lat: row.geometry_lat }
        : null,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function createLightingAsset(
  pool: Pool,
  context: TenantContext,
  input: CreateLightingAssetRequest,
): Promise<LightingAsset> {
  return withTenantTransaction(pool, scope(context), async (client) => {
    const result = await client.query<LightingRow>(
      `INSERT INTO lighting_assets (tenant_id, kind, label, parish, geometry, status, created_by)
       VALUES ($1, $2, $3, $4,
               CASE WHEN $5::float8 IS NULL THEN NULL
                    ELSE ST_SetSRID(ST_MakePoint($5::float8, $6::float8), 4326) END,
               $7, $8)
       RETURNING ${LIGHTING_COLUMNS}`,
      [
        context.tenantId,
        input.kind,
        input.label,
        input.parish ?? null,
        input.geometry?.lon ?? null,
        input.geometry?.lat ?? null,
        input.status,
        context.userId,
      ],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Lighting asset insert returned no row");
    return mapLighting(row);
  });
}

export async function listLightingAssets(
  pool: Pool,
  context: TenantContext,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<LightingAsset>> {
  return withTenantTransaction(pool, scope(context), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM lighting_assets WHERE tenant_id = $1`,
      countParams: [context.tenantId],
      dataSql: `SELECT ${LIGHTING_COLUMNS} FROM lighting_assets
                WHERE tenant_id = $1 ORDER BY label, id`,
      dataParams: [context.tenantId],
      params,
      mapRow: mapLighting,
    }),
  );
}

function publicScope(tenantId: string) {
  return { tenantId, actorId: "00000000-0000-4000-8000-000000000000" };
}

export async function listPublicWorksPublic(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<PublicWork>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM public_works WHERE tenant_id = $1`,
      countParams: [tenantId],
      dataSql: `SELECT ${WORK_COLUMNS} FROM public_works
                WHERE tenant_id = $1 ORDER BY starts_on ASC, id ASC`,
      dataParams: [tenantId],
      params,
      mapRow: mapWork,
    }),
  );
}

export async function listSchoolRoutesPublic(
  pool: Pool,
  tenantId: string,
  params: ListParams = { limit: 50, offset: 0 },
): Promise<PaginatedResult<SchoolRoute>> {
  return withTenantTransaction(pool, publicScope(tenantId), (client) =>
    paginatedQuery(client, {
      countSql: `SELECT COUNT(*)::text AS count FROM school_routes WHERE tenant_id = $1`,
      countParams: [tenantId],
      dataSql: `SELECT ${SCHOOL_ROUTE_COLUMNS} FROM school_routes
                WHERE tenant_id = $1 ORDER BY label, id`,
      dataParams: [tenantId],
      params,
      mapRow: mapSchoolRoute,
    }),
  );
}
