import type { Pool } from "@civitas/db";
import {
  tenantBrandingDefaults,
  type TenantBranding,
  type UpdateTenantBrandingRequest,
} from "@civitas/contracts";

interface BrandingRow {
  tenant_id: string;
  accent_color: string;
  surface_tint: string;
  font_key: TenantBranding["fontKey"];
  has_logo: boolean;
  logo_alt: string | null;
  logo_version: number;
  updated_at: Date;
}

const COLUMNS = `tenant_id, accent_color, surface_tint, font_key,
                 (logo_bytes IS NOT NULL) AS has_logo, logo_alt, logo_version,
                 updated_at`;

function mapBranding(row: BrandingRow): TenantBranding {
  return {
    tenantId: row.tenant_id,
    accentColor: row.accent_color,
    surfaceTint: row.surface_tint,
    fontKey: row.font_key,
    hasLogo: row.has_logo,
    logoAlt: row.logo_alt,
    logoVersion: row.logo_version,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function getTenantBranding(
  pool: Pool,
  tenantId: string,
): Promise<TenantBranding> {
  const result = await pool.query<BrandingRow>(
    `SELECT ${COLUMNS} FROM tenant_branding WHERE tenant_id = $1`,
    [tenantId],
  );
  const row = result.rows[0];
  if (!row) {
    return {
      tenantId,
      ...tenantBrandingDefaults,
      updatedAt: new Date(0).toISOString(),
    };
  }
  return mapBranding(row);
}

export async function updateTenantBranding(
  pool: Pool,
  targetTenantId: string,
  actorId: string,
  input: UpdateTenantBrandingRequest,
): Promise<TenantBranding> {
  const current = await getTenantBranding(pool, targetTenantId);
  const next = {
    accentColor: input.accentColor ?? current.accentColor,
    surfaceTint: input.surfaceTint ?? current.surfaceTint,
    fontKey: input.fontKey ?? current.fontKey,
    logoAlt: input.logoAlt === undefined ? current.logoAlt : input.logoAlt,
  };
  const result = await pool.query<BrandingRow>(
    `INSERT INTO tenant_branding
       (tenant_id, accent_color, surface_tint, font_key, logo_alt, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (tenant_id) DO UPDATE
     SET accent_color = excluded.accent_color,
         surface_tint = excluded.surface_tint,
         font_key = excluded.font_key,
         logo_alt = excluded.logo_alt,
         updated_at = now(),
         updated_by = excluded.updated_by
     RETURNING ${COLUMNS}`,
    [targetTenantId, next.accentColor, next.surfaceTint, next.fontKey, next.logoAlt, actorId],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Tenant branding upsert returned no row");
  return mapBranding(row);
}

interface LogoRow {
  logo_bytes: Buffer;
  logo_content_type: string;
  logo_alt: string;
  logo_version: number;
}

export async function getTenantLogo(
  pool: Pool,
  tenantId: string,
): Promise<{ bytes: Buffer; contentType: string; alt: string; version: number } | null> {
  const result = await pool.query<LogoRow>(
    `SELECT logo_bytes, logo_content_type, logo_alt, logo_version
     FROM tenant_branding
     WHERE tenant_id = $1 AND logo_bytes IS NOT NULL`,
    [tenantId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    bytes: row.logo_bytes,
    contentType: row.logo_content_type,
    alt: row.logo_alt,
    version: row.logo_version,
  };
}
