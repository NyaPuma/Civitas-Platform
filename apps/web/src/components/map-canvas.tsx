"use client";

import { useEffect, useRef } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { Layer, SupportPoint } from "@civitas/contracts";

export interface Viewport {
  bbox: [number, number, number, number];
  zoom: number;
}

const COLORS: Record<string, string> = {
  operational: "#1d6b4f",
  risk: "#9a4a12",
  territorial: "#2f5d8a",
  reference: "#5b6b61",
};

export interface MapCanvasProps {
  layer: Layer | null;
  supportPoints: SupportPoint[];
  onViewportChange: (viewport: Viewport) => void;
}

const SUPPORT_COLORS = {
  shelter: "#1d6b4f",
  meeting_point: "#2f5d8a",
  health_facility: "#a4262c",
  fire_station: "#9a4a12",
  police_station: "#4a3b8a",
  other: "#5b6b61",
} as const;

export function supportPointColor(kind: string): string {
  return (
    (SUPPORT_COLORS as Record<string, string | undefined>)[kind] ??
    SUPPORT_COLORS.other
  );
}

/**
 * Vector-tile map rendered from the tenant-scoped MVT endpoint through the
 * BFF. The accessible feature list lives outside this component.
 */
export function MapCanvas({
  layer,
  supportPoints,
  onViewportChange,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const currentLayer = layer;
    const container = containerRef.current;
    if (!currentLayer || !container) return;
    let disposed = false;
    let map: MapLibreMap | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (disposed || !containerRef.current) return;
      // The worker is served from public/ (see scripts/copy-maplibre-worker.mjs)
      // because bundler worker resolution differs between Turbopack and webpack.
      maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
      const color = COLORS[currentLayer.category] ?? COLORS.operational;
      const instance = new maplibregl.Map({
        container,
        style: {
          version: 8,
          sources: {
            basemap: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap contributors",
            },
            "layer-data": {
              type: "vector",
              tiles: [
                `${window.location.origin}/api/geospatial/tiles/${currentLayer.id}/{z}/{x}/{y}`,
              ],
              minzoom: 0,
              maxzoom: 16,
            },
            "support-points": {
              type: "geojson",
              data: {
                type: "FeatureCollection",
                features: supportPoints.map((point) => ({
                  type: "Feature",
                  properties: { kind: point.kind, name: point.name },
                  geometry: { type: "Point", coordinates: [point.lon, point.lat] },
                })),
              },
            },
          },
          layers: [
            { id: "basemap", type: "raster", source: "basemap" },
            {
              id: "layer-fill",
              type: "fill",
              source: "layer-data",
              "source-layer": "layer",
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: {
                "fill-color": color,
                "fill-opacity": 0.25,
                "fill-outline-color": color,
              },
            },
            {
              id: "layer-line",
              type: "line",
              source: "layer-data",
              "source-layer": "layer",
              paint: { "line-color": color, "line-width": 2 },
            },
            {
              id: "layer-point",
              type: "circle",
              source: "layer-data",
              "source-layer": "layer",
              paint: {
                "circle-color": color,
                "circle-radius": 5,
                "circle-stroke-color": "#ffffff",
                "circle-stroke-width": 1,
              },
            },
            {
              id: "support-points",
              type: "circle",
              source: "support-points",
              paint: {
                "circle-color": [
                  "match",
                  ["get", "kind"],
                  "shelter", SUPPORT_COLORS.shelter,
                  "meeting_point", SUPPORT_COLORS.meeting_point,
                  "health_facility", SUPPORT_COLORS.health_facility,
                  "fire_station", SUPPORT_COLORS.fire_station,
                  "police_station", SUPPORT_COLORS.police_station,
                  SUPPORT_COLORS.other,
                ],
                "circle-radius": 7,
                "circle-stroke-color": "#ffffff",
                "circle-stroke-width": 2,
              },
            },
          ],
        },
        center: currentLayer.bbox
          ? [
              (currentLayer.bbox.xmin + currentLayer.bbox.xmax) / 2,
              (currentLayer.bbox.ymin + currentLayer.bbox.ymax) / 2,
            ]
          : [-8.5, 39.6],
        zoom: currentLayer.bbox ? 10 : 6,
        attributionControl: { compact: true },
      });
      map = instance;
      instance.addControl(new maplibregl.NavigationControl(), "top-left");
      instance.addControl(new maplibregl.ScaleControl(), "bottom-left");
      const report = () => {
        const bounds = instance.getBounds();
        onViewportChange({
          bbox: [
            bounds.getWest(),
            bounds.getSouth(),
            bounds.getEast(),
            bounds.getNorth(),
          ],
          zoom: Math.round(instance.getZoom()),
        });
      };
      instance.on("load", report);
      instance.on("moveend", report);
    });

    return () => {
      disposed = true;
      map?.remove();
      map = null;
    };
  }, [layer, onViewportChange]);

  if (!layer) {
    return (
      <div className="map-placeholder">
        No layer selected. Import GeoJSON through the geospatial API first.
      </div>
    );
  }
  return (
    <div
      ref={containerRef}
      className="map-canvas-live"
      role="application"
      aria-label={`Interactive map for ${layer.name}. The feature list below is the accessible alternative.`}
    />
  );
}
