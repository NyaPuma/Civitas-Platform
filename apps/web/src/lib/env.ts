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

export type BasemapStyleId = "default" | "satellite" | "topo";

export interface BasemapStyle extends BasemapConfig {
  id: BasemapStyleId;
  labelKey: string;
}

const DEFAULT_SATELLITE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const DEFAULT_TOPO_URL = "https://{a-c}.tile.opentopomap.org/{z}/{x}/{y}.png";

/**
 * Configurable raster basemaps. The default style is the tenant-configured
 * tile URL (tenant profile) or the deployment BASEMAP_TILES_URL; satellite
 * and topographic styles come from env overrides with public defaults.
 * DGT orthophotos are wired by pointing BASEMAP_TILES_URL (or the tenant
 * profile) at the DGT WMS/WMTS XYZ endpoint — no code change needed.
 */
export function basemapStyles(
  tenantTilesUrl?: string | null,
): BasemapStyle[] {
  const styles: BasemapStyle[] = [];
  const defaultUrl = tenantTilesUrl ?? process.env.BASEMAP_TILES_URL;
  if (defaultUrl) {
    styles.push({
      id: "default",
      labelKey: "map.basemapDefault",
      tilesUrl: defaultUrl,
      attribution: process.env.BASEMAP_ATTRIBUTION ?? "",
    });
  }
  styles.push({
    id: "satellite",
    labelKey: "map.basemapSatellite",
    tilesUrl: process.env.BASEMAP_SATELLITE_URL ?? DEFAULT_SATELLITE_URL,
    attribution: process.env.BASEMAP_SATELLITE_ATTRIBUTION ?? "Esri World Imagery",
  });
  styles.push({
    id: "topo",
    labelKey: "map.basemapTopo",
    tilesUrl: process.env.BASEMAP_TOPO_URL ?? DEFAULT_TOPO_URL,
    attribution: process.env.BASEMAP_TOPO_ATTRIBUTION ?? "OpenTopoMap",
  });
  return styles;
}

export function basemapConfig(
  styleId?: string,
  tenantTilesUrl?: string | null,
): BasemapConfig | null {
  const styles = basemapStyles(tenantTilesUrl);
  const selected =
    styles.find((style) => style.id === styleId) ?? styles[0];
  if (!selected) return null;
  return {
    tilesUrl: selected.tilesUrl,
    attribution: selected.attribution,
  };
}

/** Satellite style for the temporal comparator, regardless of selection. */
export function satelliteBasemapConfig(
  tenantTilesUrl?: string | null,
): BasemapConfig | null {
  return basemapConfig("satellite", tenantTilesUrl);
}
