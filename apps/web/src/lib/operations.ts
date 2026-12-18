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

export async function fetchIncidents(
  accessToken: string,
  limit = 20,
): Promise<Incident[]> {
  const response = await fetch(
    `${operationsUrl()}/incidents?limit=${limit}`,
    {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    },
  );
  if (!response.ok) return [];
  const body = (await response.json()) as ListIncidentsResponse;
  return body.items;
}

export async function fetchResources(
  accessToken: string,
  limit = 50,
): Promise<Resource[]> {
  try {
    const response = await fetch(
      `${operationsUrl()}/resources?limit=${limit}`,
      {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      },
    );
    if (!response.ok) return [];
    const body = (await response.json()) as ListResourcesResponse;
    return body.items;
  } catch {
    return [];
  }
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
