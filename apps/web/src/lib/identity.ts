import { headers } from "next/headers";
import type {
  ListMembersResponse,
  ListPlatformTenantsResponse,
  Member,
  PlatformTenant,
  PublicTenantInfo,
  TenantBranding,
  TenantProfile,
} from "@civitas/contracts";
import { identityUrl } from "./env.ts";

export async function fetchMembers(accessToken: string): Promise<Member[]> {
  try {
    const response = await fetch(`${identityUrl()}/members`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as ListMembersResponse).items;
  } catch {
    return [];
  }
}

export async function fetchPlatformTenants(
  accessToken: string,
): Promise<PlatformTenant[]> {
  try {
    const response = await fetch(`${identityUrl()}/platform/tenants`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as ListPlatformTenantsResponse).items;
  } catch {
    return [];
  }
}

export async function fetchTenantProfile(
  accessToken: string,
): Promise<TenantProfile | null> {
  try {
    const response = await fetch(`${identityUrl()}/tenant/profile`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as TenantProfile;
  } catch {
    return null;
  }
}

export async function fetchTenantBranding(
  accessToken: string,
): Promise<TenantBranding | null> {
  try {
    const response = await fetch(`${identityUrl()}/tenant/branding`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as TenantBranding;
  } catch {
    return null;
  }
}

/** Public contacts for the tenant of the current host. */
export async function fetchPublicTenantInfo(): Promise<PublicTenantInfo | null> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  try {
    const response = await fetch(`${identityUrl()}/public/tenant-info`, {
      headers: { "x-forwarded-host": host },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicTenantInfo;
  } catch {
    return null;
  }
}
