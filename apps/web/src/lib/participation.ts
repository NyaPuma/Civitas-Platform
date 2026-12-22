import { headers } from "next/headers";
import type {
  ListPublicBudgetCyclesResponse,
  PublicBudgetCycle,
} from "@civitas/contracts";
import { participationUrl } from "./env.ts";

async function forwardedHost(): Promise<string> {
  const requestHeaders = await headers();
  return requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
}

/**
 * Public read path: no credential. The tenant is resolved by the participation
 * service from the forwarded host; only non-draft cycles come back.
 */
export async function fetchPublicCycles(): Promise<ListPublicBudgetCyclesResponse> {
  try {
    const response = await fetch(
      `${participationUrl()}/public/participation/cycles`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return { tenantName: "", items: [] };
    return (await response.json()) as ListPublicBudgetCyclesResponse;
  } catch {
    return { tenantName: "", items: [] };
  }
}

/** Public read path for one cycle; drafts and unknown ids resolve to null. */
export async function fetchPublicCycle(
  id: string,
): Promise<PublicBudgetCycle | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/public/participation/cycles/${encodeURIComponent(id)}`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as PublicBudgetCycle;
  } catch {
    return null;
  }
}
