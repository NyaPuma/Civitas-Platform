import type {
  Incident,
  IncidentHistoryEntry,
  IncidentHistoryResponse,
  IncidentResourceAssignment,
  ListAssignmentsResponse,
  ListIncidentsResponse,
  ListResourcesResponse,
  Resource,
} from "@civitas/contracts";
import { operationsUrl } from "./env.ts";
import { collectPages, PAGE_LIMIT } from "./paging.ts";

function pageQuery(cursor: string | null): string {
  const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
  if (cursor) query.set("cursor", cursor);
  return query.toString();
}

/** Every incident, paged by cursor (bounded, see paging.ts). */
export async function fetchIncidents(
  accessToken: string,
): Promise<Incident[]> {
  return collectPages(async (cursor) => {
    const response = await fetch(
      `${operationsUrl()}/incidents?${pageQuery(cursor)}`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return null;
    return (await response.json()) as ListIncidentsResponse;
  });
}

/** Every resource, paged by cursor (bounded, see paging.ts). */
export async function fetchResources(
  accessToken: string,
): Promise<Resource[]> {
  return collectPages(async (cursor) => {
    try {
      const response = await fetch(
        `${operationsUrl()}/resources?${pageQuery(cursor)}`,
        {
          headers: { authorization: `Bearer ${accessToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(2_000),
        },
      );
      if (!response.ok) return null;
      return (await response.json()) as ListResourcesResponse;
    } catch {
      return null;
    }
  });
}

export async function fetchIncident(
  accessToken: string,
  id: string,
): Promise<Incident | null> {
  try {
    const response = await fetch(`${operationsUrl()}/incidents/${id}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as Incident;
  } catch {
    return null;
  }
}

export async function fetchIncidentHistory(
  accessToken: string,
  id: string,
): Promise<IncidentHistoryEntry[]> {
  try {
    const response = await fetch(`${operationsUrl()}/incidents/${id}/history`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as IncidentHistoryResponse).items;
  } catch {
    return [];
  }
}

export async function fetchAssignments(
  accessToken: string,
  incidentId: string,
): Promise<IncidentResourceAssignment[]> {
  try {
    const response = await fetch(
      `${operationsUrl()}/incidents/${incidentId}/assignments`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return [];
    return ((await response.json()) as ListAssignmentsResponse).items;
  } catch {
    return [];
  }
}
