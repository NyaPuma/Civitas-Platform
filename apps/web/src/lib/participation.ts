import { headers } from "next/headers";
import {
  listPublicProposalsResponseSchema,
  publicProposalSchema,
  type ListPublicBudgetCyclesResponse,
  type PublicBudgetCycle,
  type PublicProposal,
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

/**
 * Public proposal list, optionally for one cycle. Every item is re-validated
 * so a non-published status or an internal field never reaches a page.
 */
export async function fetchPublicProposals(
  cycleId?: string,
): Promise<PublicProposal[]> {
  try {
    const query = cycleId ? `?cycleId=${encodeURIComponent(cycleId)}` : "";
    const response = await fetch(
      `${participationUrl()}/public/proposals${query}`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return [];
    const parsed = listPublicProposalsResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data.items : [];
  } catch {
    return [];
  }
}

/** Public proposal detail; unpublished, rejected or unknown ids resolve to null. */
export async function fetchPublicProposal(
  id: string,
): Promise<PublicProposal | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/public/proposals/${encodeURIComponent(id)}`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = publicProposalSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
