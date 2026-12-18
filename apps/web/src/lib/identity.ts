import type {
  ListMembersResponse,
  ListPlatformTenantsResponse,
  Member,
  PlatformTenant,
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
