import type {
  Incident,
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
