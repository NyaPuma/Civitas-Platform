"use client";

import { useEffect, useRef } from "react";
import type { BasemapConfig } from "@/lib/env.ts";

export interface MapPoint {
  lon: number;
  lat: number;
  label: string;
}

export interface PointMapProps {
  points: MapPoint[];
  basemap: BasemapConfig | null;
  /** Accessible name for the map region; the sibling list is the alternative. */
  label: string;
}

const FALLBACK_CENTER: [number, number] = [-8.5, 39.6];

/**
 * Minimal MapLibre point map over the tenant basemap. Points render as a
 * single GeoJSON circle layer (no per-point DOM markers), so large registers
 * stay cheap; the readable alternative is always the list beside it.
 */
export function PointMap({ points, basemap, label }: PointMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let map: { remove: () => void } | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (disposed || !containerRef.current) return;
      maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
      const geojson = {
        type: "FeatureCollection",
        features: points.map((point) => ({
          type: "Feature",
          properties: { label: point.label },
          geometry: { type: "Point", coordinates: [point.lon, point.lat] },
        })),
      };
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
            points: { type: "geojson", data: geojson },
          },
          layers: [
            ...(basemap
              ? [{ id: "basemap", type: "raster" as const, source: "basemap" }]
              : []),
            {
              id: "points",
              type: "circle" as const,
              source: "points",
              paint: {
                "circle-radius": 7,
                "circle-color": "#1d4ed8",
                "circle-stroke-width": 2,
                "circle-stroke-color": "#ffffff",
              },
            },
          ],
        },
        center: points[0]
          ? [points[0].lon, points[0].lat]
          : FALLBACK_CENTER,
        zoom: points.length > 0 ? 12 : 6,
      });
      map = instance;
      if (points.length > 1) {
        const bounds = new maplibregl.LngLatBounds(
          [points[0]!.lon, points[0]!.lat],
          [points[0]!.lon, points[0]!.lat],
        );
        for (const point of points) bounds.extend([point.lon, point.lat]);
        instance.fitBounds(bounds, { padding: 40, maxZoom: 14 });
      }
      const popup = new maplibregl.Popup({ closeButton: false });
      instance.on("click", "points", (event) => {
        const feature = event.features?.[0];
        const labelText = feature?.properties?.label;
        const geometry = feature?.geometry;
        if (
          typeof labelText === "string" &&
          geometry?.type === "Point"
        ) {
          const escaped = labelText
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
          popup
            .setLngLat(geometry.coordinates as [number, number])
            .setHTML(escaped)
            .addTo(instance);
        }
      });
    });

    return () => {
      disposed = true;
      map?.remove();
    };
  }, [points, basemap]);

  return (
    <div
      ref={containerRef}
      className="map-canvas-live point-picker-canvas"
      role="region"
      aria-label={label}
    />
  );
}
