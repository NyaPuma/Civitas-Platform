export interface HostTenant {
  tenantId: string;
  status: string;
  slug?: string;
  name?: string;
}

export type TenantResolver = (host: string) => Promise<HostTenant | null>;

const CACHE_TTL_MS = 60_000;
const NEGATIVE_TTL_MS = 30_000;

/**
 * Resolves a host to a tenant through the identity service, the only owner of
 * the tenant registry. Failures are propagated so callers fail closed.
 */
export function createHostResolver(identityUrl: string): TenantResolver {
  const cache = new Map<
    string,
    { value: HostTenant | null; expiresAt: number }
  >();
  return async (host) => {
    const cached = cache.get(host);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const response = await fetch(
      `${identityUrl}/internal/tenants/resolve?host=${encodeURIComponent(host)}`,
      { signal: AbortSignal.timeout(2_000) },
    );
    if (response.status === 404) {
      cache.set(host, { value: null, expiresAt: Date.now() + NEGATIVE_TTL_MS });
      return null;
    }
    if (!response.ok) {
      throw new Error(`Tenant resolution failed with status ${response.status}`);
    }
    const body = (await response.json()) as {
      tenantId: string;
      status: string;
      slug?: string;
      name?: string;
    };
    const value: HostTenant = {
      tenantId: body.tenantId,
      status: body.status,
      slug: body.slug,
      name: body.name,
    };
    cache.set(host, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  };
}
