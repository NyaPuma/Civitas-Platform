"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { BasemapConfig } from "@/lib/env.ts";
import { MAP_COLORS } from "@/lib/palette.ts";

export interface MapPoint {
  lon: number;
  lat: number;
}

export interface PointPickerProps {
  basemap: BasemapConfig | null;
  value: MapPoint | null;
  onChange: (point: MapPoint | null) => void;
  /** Accessible name of the interactive map. */
  ariaLabel: string;
  className?: string;
}

const FALLBACK_CENTER: [number, number] = [-8.5, 39.6];
const EMPTY_COLLECTION = {
  type: "FeatureCollection" as const,
  features: [],
};

function parseCoordinate(value: string, min: number, max: number) {
  const parsed = Number(value);
  return value.trim() !== "" &&
    Number.isFinite(parsed) &&
    parsed >= min &&
    parsed <= max
    ? parsed
    : null;
}

/**
 * Click-to-place point picker shared by the citizen suggestion form and the
 * staff incident form. The map is the pointer path; the two coordinate fields
 * below it are the keyboard path and always reflect the selected point.
 */
export function PointPicker({
  basemap,
  value,
  onChange,
  ariaLabel,
  className,
}: PointPickerProps) {
  const t = useTranslations();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [mapReady, setMapReady] = useState(false);
  const [lonText, setLonText] = useState("");
  const [latText, setLatText] = useState("");

  useEffect(() => {
    setLonText(value ? String(value.lon) : "");
    setLatText(value ? String(value.lat) : "");
  }, [value]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let map: MapLibreMap | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (disposed || !containerRef.current) return;
      // The worker is served from public/ (see scripts/copy-maplibre-worker.mjs).
      maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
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
            picked: { type: "geojson", data: EMPTY_COLLECTION },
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
            {
              id: "picked",
              type: "circle",
              source: "picked",
              paint: {
                "circle-color": MAP_COLORS.operational,
                "circle-radius": 8,
                "circle-stroke-color": MAP_COLORS.stroke,
                "circle-stroke-width": 2,
              },
            },
          ],
        },
        center: FALLBACK_CENTER,
        zoom: 6,
        attributionControl: { compact: true },
      });
      map = instance;
      mapRef.current = instance;
      instance.addControl(new maplibregl.NavigationControl(), "top-left");
      instance.on("load", () => {
        if (!disposed) setMapReady(true);
      });
      instance.on("click", (event) => {
        onChangeRef.current({
          lon: Number(event.lngLat.lng.toFixed(6)),
          lat: Number(event.lngLat.lat.toFixed(6)),
        });
      });
    });

    return () => {
      disposed = true;
      map?.remove();
      map = null;
      mapRef.current = null;
      setMapReady(false);
    };
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("picked") as GeoJSONSource | undefined;
    source?.setData(
      value
        ? {
            type: "Feature",
            properties: {},
            geometry: {
              type: "Point",
              coordinates: [value.lon, value.lat],
            },
          }
        : EMPTY_COLLECTION,
    );
  }, [value, mapReady]);

  function commit(lon: string, lat: string) {
    const parsedLon = parseCoordinate(lon, -180, 180);
    const parsedLat = parseCoordinate(lat, -90, 90);
    onChange(
      parsedLon !== null && parsedLat !== null
        ? { lon: parsedLon, lat: parsedLat }
        : null,
    );
  }

  return (
    <div className="stack point-picker">
      <div
        ref={containerRef}
        className={`map-canvas-live point-picker-canvas${className ? ` ${className}` : ""}`}
        role="application"
        aria-label={ariaLabel}
        data-map-ready={mapReady}
      />
      <div className="row-form">
        <label className="field">
          <span>{t("fields.longitude")}</span>
          <input
            name="longitude"
            inputMode="decimal"
            value={lonText}
            onChange={(event) => {
              setLonText(event.target.value);
              commit(event.target.value, latText);
            }}
          />
        </label>
        <label className="field">
          <span>{t("fields.latitude")}</span>
          <input
            name="latitude"
            inputMode="decimal"
            value={latText}
            onChange={(event) => {
              setLatText(event.target.value);
              commit(lonText, event.target.value);
            }}
          />
        </label>
        {value ? (
          <button
            className="button ghost"
            type="button"
            onClick={() => onChange(null)}
          >
            {t("incidents.clearPoint")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
