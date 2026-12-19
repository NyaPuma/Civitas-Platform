import type { Pool } from "@civitas/db";
import {
  tenantBrandingDefaults,
  type TenantBranding,
  type UpdateTenantBrandingRequest,
  type UploadTenantLogoRequest,
} from "@civitas/contracts";
import { BadRequestError } from "@civitas/service-kit";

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
  };
  // The logo columns belong to the logo endpoint. Passing logo_alt here would
  // make the INSERT's proposed row violate tenant_branding_logo_complete
  // before ON CONFLICT could preserve the stored logo.
  const result = await pool.query<BrandingRow>(
    `INSERT INTO tenant_branding
       (tenant_id, accent_color, surface_tint, font_key, updated_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id) DO UPDATE
     SET accent_color = excluded.accent_color,
         surface_tint = excluded.surface_tint,
         font_key = excluded.font_key,
         updated_at = now(),
         updated_by = excluded.updated_by
     RETURNING ${COLUMNS}`,
    [targetTenantId, next.accentColor, next.surfaceTint, next.fontKey, actorId],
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

const MAX_LOGO_BYTES = 64 * 1024;
const MAX_LOGO_SIDE = 512;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function detectLogoType(bytes: Buffer): "image/png" | "image/webp" | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function webpSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 16) return null;
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8X") {
    if (bytes.length < 30) return null;
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  if (chunk === "VP8L") {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 ") {
    if (bytes.length < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) {
      return null;
    }
    return {
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }
  return null;
}

function decodeLogo(input: UploadTenantLogoRequest): Buffer {
  const bytes = Buffer.from(input.dataBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) {
    throw new BadRequestError("Logo must be at most 64 KB");
  }
  const detected = detectLogoType(bytes);
  if (!detected || detected !== input.contentType) {
    throw new BadRequestError("Unsupported logo format");
  }
  const size = detected === "image/png" ? pngSize(bytes) : webpSize(bytes);
  if (!size) throw new BadRequestError("Unsupported logo format");
  if (size.width > MAX_LOGO_SIDE || size.height > MAX_LOGO_SIDE) {
    throw new BadRequestError("Logo must be at most 512x512");
  }
  return bytes;
}

export async function uploadTenantLogo(
  pool: Pool,
  targetTenantId: string,
  actorId: string,
  input: UploadTenantLogoRequest,
): Promise<TenantBranding> {
  const bytes = decodeLogo(input);
  const result = await pool.query<BrandingRow>(
    `INSERT INTO tenant_branding
       (tenant_id, logo_bytes, logo_content_type, logo_alt, logo_version, updated_by)
     VALUES ($1, $2, $3, $4, 1, $5)
     ON CONFLICT (tenant_id) DO UPDATE
     SET logo_bytes = excluded.logo_bytes,
         logo_content_type = excluded.logo_content_type,
         logo_alt = excluded.logo_alt,
         logo_version = tenant_branding.logo_version + 1,
         updated_at = now(),
         updated_by = excluded.updated_by
     RETURNING ${COLUMNS}`,
    [targetTenantId, bytes, input.contentType, input.altText, actorId],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Tenant logo upsert returned no row");
  return mapBranding(row);
}

export async function deleteTenantLogo(
  pool: Pool,
  targetTenantId: string,
  actorId: string,
): Promise<TenantBranding> {
  // Clear the full logo triple in one statement: the database constraint
  // rejects any partial state.
  const result = await pool.query<BrandingRow>(
    `UPDATE tenant_branding
     SET logo_bytes = NULL, logo_content_type = NULL, logo_alt = NULL,
         logo_version = logo_version + 1, updated_at = now(), updated_by = $2
     WHERE tenant_id = $1
     RETURNING ${COLUMNS}`,
    [targetTenantId, actorId],
  );
  const row = result.rows[0];
  return row ? mapBranding(row) : getTenantBranding(pool, targetTenantId);
}
