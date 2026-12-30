import type { Pool } from "@civitas/db";
import { tenantBrandingDefaults, type PublicTenantBranding } from "@civitas/contracts";
import type { RedisClient } from "@civitas/service-kit";

export type { RedisClient };

export interface ResolvedTenant {
  tenantId: string;
  slug: string;
  name: string;
  status: string;
  defaultLocale: string | null;
  timeZone: string;
  basemapTilesUrl: string | null;
  branding: PublicTenantBranding;
}

const CACHE_TTL_SECONDS = 60;

/** Every domain that resolves to the tenant, for cache invalidation. */
export async function hostsForTenant(pool: Pool, tenantId: string): Promise<string[]> {
  const result = await pool.query<{ domain: string }>(
    "SELECT domain FROM tenant_domains WHERE tenant_id = $1 ORDER BY domain",
    [tenantId],
  );
  return result.rows.map((row) => row.domain);
}

/**
 * Host -> tenant lookup. The host is only a lookup key; access still requires
 * a matching credential and membership. Unknown hosts return null (fail
 * closed) - there is no default tenant.
 */
export class TenantRegistry {
  constructor(
    private readonly pool: Pool,
    private readonly redis: RedisClient | null,
  ) {}

  async resolveHost(host: string): Promise<ResolvedTenant | null> {
    const cacheKey = `host:${host}`;
    if (this.redis) {
      try {
        const cached = await this.redis.get(cacheKey);
        if (cached) {
          // Entries written before branding or defaultLocale existed lack
          // them; treat those as a miss so the database fills in the
          // current shape.
          const tenant = JSON.parse(cached) as Partial<ResolvedTenant>;
          if (tenant.branding && "defaultLocale" in tenant && "timeZone" in tenant) {
            return tenant as ResolvedTenant;
          }
        }
      } catch {
        // Cache is an optimization only; fall through to the database.
      }
    }
    const result = await this.pool.query<{
      id: string;
      slug: string;
      name: string;
      status: string;
      accent_color: string;
      surface_tint: string;
      font_key: PublicTenantBranding["fontKey"];
      has_logo: boolean;
      logo_alt: string | null;
      logo_version: number;
      default_locale: string | null;
      time_zone: string | null;
      basemap_tiles_url: string | null;
    }>(
      `SELECT t.id, t.slug, t.name, t.status,
              COALESCE(b.accent_color, $2) AS accent_color,
              COALESCE(b.surface_tint, $3) AS surface_tint,
              COALESCE(b.font_key, $4) AS font_key,
              b.logo_bytes IS NOT NULL AS has_logo,
              b.logo_alt,
              COALESCE(b.logo_version, 0) AS logo_version,
              p.default_locale,
              COALESCE(p.time_zone, 'Europe/Lisbon') AS time_zone,
              p.basemap_tiles_url
       FROM tenant_domains d
       JOIN tenants t ON t.id = d.tenant_id
       LEFT JOIN tenant_branding b ON b.tenant_id = t.id
       LEFT JOIN tenant_profiles p ON p.tenant_id = t.id
       WHERE d.domain = $1
         AND (d.is_primary OR d.verified_at IS NOT NULL)`,
      [
        host,
        tenantBrandingDefaults.accentColor,
        tenantBrandingDefaults.surfaceTint,
        tenantBrandingDefaults.fontKey,
      ],
    );
    const row = result.rows[0];
    if (!row) return null;
    const tenant: ResolvedTenant = {
      tenantId: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status,
      defaultLocale: row.default_locale,
      timeZone: row.time_zone ?? "Europe/Lisbon",
      basemapTilesUrl: row.basemap_tiles_url,
      branding: {
        accentColor: row.accent_color,
        surfaceTint: row.surface_tint,
        fontKey: row.font_key,
        hasLogo: row.has_logo,
        logoAlt: row.logo_alt,
        logoVersion: row.logo_version,
      },
    };
    if (this.redis) {
      try {
        await this.redis.set(cacheKey, JSON.stringify(tenant), {
          EX: CACHE_TTL_SECONDS,
        });
      } catch {
        // Ignore cache write failures.
      }
    }
    return tenant;
  }
}
