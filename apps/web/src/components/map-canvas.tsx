"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Layer, SupportPoint } from "@civitas/contracts";
import {
  SUPPORT_COLORS,
  supportPointsToFeatureCollection,
} from "@/lib/support-points-map";
import { MAP_COLORS } from "@/lib/palette.ts";
import type { BasemapConfig } from "@/lib/env.ts";

export interface Viewport {
  bbox: [number, number, number, number];
  zoom: number;
}

export interface MapCanvasProps {
  layer: Layer | null;
  supportPoints: SupportPoint[];
  basemap: BasemapConfig | null;
  onViewportChange: (viewport: Viewport) => void;
  /** Temporal comparator: second raster (usually satellite) over the base. */
  compareBasemap?: BasemapConfig | null;
  compareOpacity?: number;
  /** Extrude polygon features with a numeric `height` property. */
  extrude?: boolean;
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
  compareBasemap,
  compareOpacity = 1,
  extrude = false,
}: MapCanvasProps) {
  const t = useTranslations();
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
      const color = MAP_COLORS[currentLayer.category];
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
            ...(compareBasemap
              ? {
                  "basemap-compare": {
                    type: "raster" as const,
                    tiles: [compareBasemap.tilesUrl],
                    tileSize: 256,
                    attribution: compareBasemap.attribution,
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
              paint: { "background-color": MAP_COLORS.paper },
            },
            ...(basemap
              ? [{ id: "basemap", type: "raster" as const, source: "basemap" }]
              : []),
            ...(compareBasemap
              ? [
                  {
                    id: "basemap-compare",
                    type: "raster" as const,
                    source: "basemap-compare",
                    paint: { "raster-opacity": compareOpacity },
                  },
                ]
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
            ...(extrude
              ? ([
                  {
                    id: "layer-extrude",
                    type: "fill-extrusion",
                    source: "layer-data",
                    "source-layer": "layer",
                    filter: ["==", ["geometry-type"], "Polygon"],
                    paint: {
                      "fill-extrusion-color": color,
                      "fill-extrusion-height": [
                        "coalesce",
                        ["to-number", ["get", "height"], 0],
                        0,
                      ],
                      "fill-extrusion-opacity": 0.75,
                    },
                  },
                ] as never[])
              : []),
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
                "circle-stroke-color": MAP_COLORS.stroke,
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
                "circle-stroke-color": MAP_COLORS.stroke,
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
      instance.on("load", () => {
        report();
        if (extrude) instance.setPitch(45);
      });
      instance.on("moveend", report);
    });

    return () => {
      disposed = true;
      map?.remove();
      map = null;
      mapRef.current = null;
    };
  }, [layer, onViewportChange, basemap, compareBasemap, extrude]);

  // The map is created once per layer; push new support-point data into the
  // existing GeoJSON source instead of recreating the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("support-points") as GeoJSONSource | undefined;
    source?.setData(supportPointsToFeatureCollection(supportPoints));
  }, [supportPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (map?.getLayer("basemap-compare")) {
      map.setPaintProperty("basemap-compare", "raster-opacity", compareOpacity);
    }
  }, [compareOpacity]);

  if (!layer) {
    return (
      <div className="map-placeholder">{t("map.noLayerSelected")}</div>
    );
  }
  return (
    <div
      ref={containerRef}
      className="map-canvas-live"
      role="application"
      aria-label={t("map.canvasLabel", { layer: layer.name })}
    />
  );
}
