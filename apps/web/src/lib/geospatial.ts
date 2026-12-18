import type { Layer, ListLayersResponse } from "@civitas/contracts";
import { geospatialUrl } from "./env.ts";

export async function fetchLayers(accessToken: string): Promise<Layer[]> {
  try {
    const response = await fetch(`${geospatialUrl()}/layers`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return [];
    return ((await response.json()) as ListLayersResponse).items;
  } catch {
    return [];
  }
}
