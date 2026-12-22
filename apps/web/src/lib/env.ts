const DEFAULT_IDENTITY_URL = "http://127.0.0.1:4001";
const DEFAULT_OPERATIONS_URL = "http://127.0.0.1:4002";
const DEFAULT_GEOSPATIAL_URL = "http://127.0.0.1:4005";
const DEFAULT_CONTENT_URL = "http://127.0.0.1:4006";
const DEFAULT_DOCUMENTS_URL = "http://127.0.0.1:4007";
const DEFAULT_PARTICIPATION_URL = "http://127.0.0.1:4008";
const DEFAULT_WORKER_URL = "http://127.0.0.1:4004";

export function identityUrl(): string {
  return process.env.IDENTITY_URL ?? DEFAULT_IDENTITY_URL;
}

export function operationsUrl(): string {
  return process.env.OPERATIONS_URL ?? DEFAULT_OPERATIONS_URL;
}

export function geospatialUrl(): string {
  return process.env.GEOSPATIAL_URL ?? DEFAULT_GEOSPATIAL_URL;
}

/** Port of the realtime gateway in development; same origin when unset. */
export function contentUrl(): string {
  return process.env.CONTENT_URL ?? DEFAULT_CONTENT_URL;
}

export function documentsUrl(): string {
  return process.env.DOCUMENTS_URL ?? DEFAULT_DOCUMENTS_URL;
}

export function participationUrl(): string {
  return process.env.PARTICIPATION_URL ?? DEFAULT_PARTICIPATION_URL;
}

export function workerUrl(): string {
  return process.env.WORKER_URL ?? DEFAULT_WORKER_URL;
}

export function realtimePort(): string | null {
  return process.env.REALTIME_PORT ?? process.env.NEXT_PUBLIC_REALTIME_PORT ?? "4003";
}

export interface BasemapConfig {
  tilesUrl: string;
  attribution: string;
  maxZoom?: number;
}

/**
 * Optional raster basemap. When unset the map renders tenant data on a plain
 * background with no external tile dependency.
 */
export function basemapConfig(): BasemapConfig | null {
  const tilesUrl = process.env.BASEMAP_TILES_URL;
  if (!tilesUrl) return null;
  return {
    tilesUrl,
    attribution: process.env.BASEMAP_ATTRIBUTION ?? "",
  };
}
