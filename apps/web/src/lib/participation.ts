import { headers } from "next/headers";
import {
  assemblyMeetingDetailSchema,
  listAssemblyMeetingsResponseSchema,
  listBudgetCyclesResponseSchema,
  listPublicAssemblyMeetingsResponseSchema,
  listPublicProposalsResponseSchema,
  listStaffProposalsResponseSchema,
  publicAssemblyMeetingDetailSchema,
  publicProposalSchema,
  publicTransparencySchema,
  resultSnapshotSchema,
  staffProposalDetailSchema,
  votingStateSchema,
  type AssemblyMeeting,
  type AssemblyMeetingDetail,
  type BudgetCycle,
  type ListPublicAssemblyMeetingsResponse,
  type ListPublicBudgetCyclesResponse,
  type PublicAssemblyMeetingDetail,
  type PublicBudgetCycle,
  type PublicProposal,
  type PublicTransparency,
  type ResultSnapshot,
  type StaffProposal,
  type StaffProposalDetail,
  type VotingState,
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

/**
 * Server-derived voting availability for one cycle. The response is
 * re-validated, so the page can never render an enabled ballot from a
 * malformed or unexpected payload.
 */
export async function fetchVotingState(
  cycleId: string,
): Promise<VotingState | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/cycles/${encodeURIComponent(cycleId)}/voting`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = votingStateSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Staff board list. The token carries the principal; the participation
 * service scopes every row to that tenant and rechecks the permission.
 */
export async function fetchStaffProposals(
  token: string,
): Promise<StaffProposal[]> {
  try {
    const response = await fetch(`${participationUrl()}/participation/proposals`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    const parsed = listStaffProposalsResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data.items : [];
  } catch {
    return [];
  }
}

/** Staff cycle list for the results board; failures resolve to an empty list. */
export async function fetchStaffCycles(token: string): Promise<BudgetCycle[]> {
  try {
    const response = await fetch(`${participationUrl()}/participation/cycles`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    const parsed = listBudgetCyclesResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data.items : [];
  } catch {
    return [];
  }
}

/** Staff read of the stored results snapshot; none computed yet resolves to null. */
export async function fetchStaffResults(
  token: string,
  cycleId: string,
): Promise<ResultSnapshot | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/participation/cycles/${encodeURIComponent(cycleId)}/results`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = resultSnapshotSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Public assembly list. No credential: the participation service resolves the
 * tenant from the forwarded host and only published, completed or archived
 * meetings come back. Responses are re-validated so staff fields (versions,
 * internal document ids) can never reach a page through a malformed payload.
 */
export async function fetchPublicAssemblies(): Promise<ListPublicAssemblyMeetingsResponse> {
  try {
    const response = await fetch(
      `${participationUrl()}/public/assemblies`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return { items: [] };
    const parsed = listPublicAssemblyMeetingsResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data : { items: [] };
  } catch {
    return { items: [] };
  }
}

/** Public assembly detail; draft, scheduled or unknown ids resolve to null. */
export async function fetchPublicAssembly(
  id: string,
): Promise<PublicAssemblyMeetingDetail | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/public/assemblies/${encodeURIComponent(id)}`,
      {
        headers: { "x-forwarded-host": await forwardedHost() },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = publicAssemblyMeetingDetailSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Staff meeting list for the management board; failures resolve to empty. */
export async function fetchStaffMeetings(
  token: string,
): Promise<AssemblyMeeting[]> {
  try {
    const response = await fetch(`${participationUrl()}/assemblies`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    const parsed = listAssemblyMeetingsResponseSchema.safeParse(
      await response.json(),
    );
    return parsed.success ? parsed.data.items : [];
  } catch {
    return [];
  }
}

/** Staff meeting detail; unknown or foreign ids resolve to null. */
export async function fetchStaffMeeting(
  token: string,
  id: string,
): Promise<AssemblyMeetingDetail | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/assemblies/${encodeURIComponent(id)}`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = assemblyMeetingDetailSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface TransparencyResult {
  data: PublicTransparency | null;
  degraded: boolean;
}

/** Public transparency aggregate; failures are explicit (`degraded`), never empty-by-silence. */
export async function fetchPublicTransparency(): Promise<TransparencyResult> {
  try {
    const response = await fetch(`${participationUrl()}/public/transparency`, {
      headers: { "x-forwarded-host": await forwardedHost() },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return { data: null, degraded: true };
    const parsed = publicTransparencySchema.safeParse(await response.json());
    return parsed.success
      ? { data: parsed.data, degraded: false }
      : { data: null, degraded: true };
  } catch {
    return { data: null, degraded: true };
  }
}

/** Staff detail with the full audit trail; unknown or foreign ids resolve to null. */
export async function fetchStaffProposal(
  token: string,
  id: string,
): Promise<StaffProposalDetail | null> {
  try {
    const response = await fetch(
      `${participationUrl()}/participation/proposals/${encodeURIComponent(id)}`,
      {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    const parsed = staffProposalDetailSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
