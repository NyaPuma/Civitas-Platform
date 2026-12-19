import type { Pool } from "@civitas/db";
import type { RedisClient } from "@civitas/service-kit";

export type { RedisClient };

export interface ResolvedTenant {
  tenantId: string;
  slug: string;
  name: string;
  status: string;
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
        if (cached) return JSON.parse(cached) as ResolvedTenant;
      } catch {
        // Cache is an optimization only; fall through to the database.
      }
    }
    const result = await this.pool.query<{
      id: string;
      slug: string;
      name: string;
      status: string;
    }>(
      `SELECT t.id, t.slug, t.name, t.status
       FROM tenant_domains d
       JOIN tenants t ON t.id = d.tenant_id
       WHERE d.domain = $1`,
      [host],
    );
    const row = result.rows[0];
    if (!row) return null;
    const tenant: ResolvedTenant = {
      tenantId: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status,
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
