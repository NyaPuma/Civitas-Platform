"use client";

import { useEffect, useRef } from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Layer, SupportPoint } from "@civitas/contracts";
import {
  SUPPORT_COLORS,
  supportPointsToFeatureCollection,
} from "@/lib/support-points-map";
import type { BasemapConfig } from "@/lib/env.ts";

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
  basemap: BasemapConfig | null;
  onViewportChange: (viewport: Viewport) => void;
}

export interface MapCanvasProps {
  layer: Layer | null;
  supportPoints: SupportPoint[];
  basemap: BasemapConfig | null;
  onViewportChange: (viewport: Viewport) => void;
}

/**
 * Vector-tile map rendered from the tenant-scoped MVT endpoint through the
 * BFF. The accessible feature list lives outside this component.
 */
export function MapCanvas({
  layer,
  supportPoints,
  basemap,
  onViewportChange,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);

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
            ...(basemap
              ? {
                  basemap: {
                    type: "raster" as const,
                    tiles: [basemap.tilesUrl],
                    tileSize: 256,
                    attribution: basemap.attribution,
                  },
                }
              : {}),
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
              data: supportPointsToFeatureCollection(supportPoints),
            },
          },
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#eef4ef" },
            },
            ...(basemap
              ? [{ id: "basemap", type: "raster" as const, source: "basemap" }]
              : []),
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
      mapRef.current = instance;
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
      mapRef.current = null;
    };
  }, [layer, onViewportChange]);

  // The map is created once per layer; push new support-point data into the
  // existing GeoJSON source instead of recreating the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("support-points") as GeoJSONSource | undefined;
    source?.setData(supportPointsToFeatureCollection(supportPoints));
  }, [supportPoints]);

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
