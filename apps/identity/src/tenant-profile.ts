import type { Pool } from "@civitas/db";
import type {
  AccessTokenClaims,
  Locale,
  TenantProfile,
  UpdateTenantProfileRequest,
} from "@civitas/contracts";
import { NotFoundError } from "@civitas/service-kit";

interface ProfileRow {
  tenant_id: string;
  emergency_phone: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  notes: string | null;
  default_locale: Locale | null;
  time_zone: string;
  basemap_tiles_url: string | null;
  updated_at: Date;
}

function mapProfile(row: ProfileRow): TenantProfile {
  return {
    tenantId: row.tenant_id,
    emergencyPhone: row.emergency_phone,
    email: row.email,
    address: row.address,
    website: row.website,
    notes: row.notes,
    defaultLocale: row.default_locale,
    timeZone: row.time_zone,
    basemapTilesUrl: row.basemap_tiles_url,
    updatedAt: row.updated_at.toISOString(),
  };
}

const COLUMNS = `tenant_id, emergency_phone, email, address, website, notes,
                 default_locale, time_zone, basemap_tiles_url, updated_at`;

export async function getTenantProfile(
  pool: Pool,
  tenantId: string,
): Promise<TenantProfile> {
  const result = await pool.query<ProfileRow>(
    `SELECT ${COLUMNS} FROM tenant_profiles WHERE tenant_id = $1`,
    [tenantId],
  );
  const row = result.rows[0];
  if (!row) {
    return {
      tenantId,
      emergencyPhone: null,
      email: null,
      address: null,
      website: null,
      notes: null,
      defaultLocale: null,
      timeZone: "Europe/Lisbon",
      basemapTilesUrl: null,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return mapProfile(row);
}

export async function updateTenantProfile(
  pool: Pool,
  claims: AccessTokenClaims,
  input: UpdateTenantProfileRequest,
): Promise<TenantProfile> {
  const current = await getTenantProfile(pool, claims.tid);
  const next = {
    emergencyPhone:
      input.emergencyPhone === undefined ? current.emergencyPhone : input.emergencyPhone,
    email: input.email === undefined ? current.email : input.email,
    address: input.address === undefined ? current.address : input.address,
    website: input.website === undefined ? current.website : input.website,
    notes: input.notes === undefined ? current.notes : input.notes,
    defaultLocale:
      input.defaultLocale === undefined ? current.defaultLocale : input.defaultLocale,
    timeZone: input.timeZone === undefined ? current.timeZone : input.timeZone,
    basemapTilesUrl:
      input.basemapTilesUrl === undefined
        ? current.basemapTilesUrl
        : input.basemapTilesUrl,
  };
  const result = await pool.query<ProfileRow>(
    `INSERT INTO tenant_profiles
       (tenant_id, emergency_phone, email, address, website, notes, default_locale, time_zone, basemap_tiles_url, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (tenant_id) DO UPDATE
     SET emergency_phone = excluded.emergency_phone,
         email = excluded.email,
         address = excluded.address,
         website = excluded.website,
         notes = excluded.notes,
         default_locale = excluded.default_locale,
         time_zone = excluded.time_zone,
         basemap_tiles_url = excluded.basemap_tiles_url,
         updated_at = now(),
         updated_by = excluded.updated_by
     RETURNING ${COLUMNS}`,
    [
      claims.tid,
      next.emergencyPhone,
      next.email,
      next.address,
      next.website,
      next.notes,
      next.defaultLocale,
      next.timeZone,
      next.basemapTilesUrl,
      claims.sub,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new NotFoundError("Tenant profile not found");
  return mapProfile(row);
}
