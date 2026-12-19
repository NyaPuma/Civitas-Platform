import { cache } from "react";
import { headers } from "next/headers";
import type { PublicTenantBranding } from "@civitas/contracts";
import { identityUrl } from "./env.ts";

export interface WebTenant {
  tenantId: string;
  slug: string;
  name: string;
  status: string;
  branding: PublicTenantBranding;
}

function hostWithoutPort(raw: string | null): string | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase().split(",")[0]?.trim();
  if (!value) return null;
  return value.replace(/:\d{1,5}$/, "").replace(/\.$/, "") || null;
}

/**
 * Tenant is resolved from the request host through the identity service.
 * Unknown hosts return null (fail closed). Cached per request only.
 */
export const resolveTenant = cache(async (): Promise<WebTenant | null> => {
  const requestHeaders = await headers();
  const host = hostWithoutPort(
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
  );
  if (!host) return null;
  try {
    const response = await fetch(
      `${identityUrl()}/internal/tenants/resolve?host=${encodeURIComponent(host)}`,
      { cache: "no-store", signal: AbortSignal.timeout(2_000) },
    );
    if (!response.ok) return null;
    return (await response.json()) as WebTenant;
  } catch {
    return null;
  }
});
