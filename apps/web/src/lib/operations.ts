import type { Incident, ListIncidentsResponse } from "@civitas/contracts";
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
