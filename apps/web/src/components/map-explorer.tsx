"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Layer } from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";

const WIDTH = 800;
const HEIGHT = 480;

interface Position {
  lon: number;
  lat: number;
}

interface MapFeature {
  type: "Feature";
  id: string;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}

export interface MapExplorerProps {
  initialLayers: Layer[];
  realtimePort: string | null;
}

function centerOfLayer(layer: Layer | undefined): Position {
  if (layer?.bbox) {
    return {
      lon: (layer.bbox.xmin + layer.bbox.xmax) / 2,
      lat: (layer.bbox.ymin + layer.bbox.ymax) / 2,
    };
  }
  return { lon: -8.5, lat: 39.6 };
}

function asPosition(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon = value[0];
  const lat = value[1];
  return typeof lon === "number" && typeof lat === "number" ? [lon, lat] : null;
}

function toLines(coordinates: unknown): Array<Array<[number, number]>> {
  if (!Array.isArray(coordinates)) return [];
  return coordinates
    .map((line) => (Array.isArray(line) ? line.map(asPosition).filter((p): p is [number, number] => p !== null) : []))
    .filter((line) => line.length > 0);
}

function toRings(coordinates: unknown): Array<Array<Array<[number, number]>>> {
  if (!Array.isArray(coordinates)) return [];
  return coordinates
    .map((rings) => (Array.isArray(rings) ? toLines(rings) : []))
    .filter((rings) => rings.length > 0);
}

export function MapExplorer({ initialLayers, realtimePort }: MapExplorerProps) {
  const [layers, setLayers] = useState<Layer[]>(initialLayers);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    initialLayers[0]?.id ?? null,
  );
  const [center, setCenter] = useState<Position>(() =>
    centerOfLayer(initialLayers[0]),
  );
  const [zoom, setZoom] = useState(6);
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedLayer = layers.find((layer) => layer.id === selectedLayerId);
  const bounds = useMemo(() => {
    const span = 360 / 2 ** Math.max(1, Math.min(18, zoom));
    const latSpan = span * 0.6;
    return {
      minLon: Math.max(-180, center.lon - span / 2),
      maxLon: Math.min(180, center.lon + span / 2),
      minLat: Math.max(-85, center.lat - latSpan / 2),
      maxLat: Math.min(85, center.lat + latSpan / 2),
    };
  }, [center, zoom]);

  const loadFeatures = useCallback(async () => {
    if (!selectedLayerId) {
      setFeatures([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        layerId: selectedLayerId,
        bbox: [bounds.minLon, bounds.minLat, bounds.maxLon, bounds.maxLat].join(","),
        zoom: String(zoom),
        limit: "500",
      });
      const response = await fetch(`/api/geospatial/features?${params}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setError("Could not load features for this view.");
        setFeatures([]);
        return;
      }
      const body = (await response.json()) as {
        features: MapFeature[];
        truncated: boolean;
      };
      setFeatures(body.features);
      setTruncated(body.truncated);
    } catch {
      setError("Network error while loading features.");
    } finally {
      setLoading(false);
    }
  }, [selectedLayerId, bounds.minLon, bounds.minLat, bounds.maxLon, bounds.maxLat, zoom]);

  useEffect(() => {
    const timer = setTimeout(() => void loadFeatures(), 250);
    return () => clearTimeout(timer);
  }, [loadFeatures]);

  const refreshLayers = useCallback(async () => {
    const response = await fetch("/api/geospatial/layers", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as { items: Layer[] };
    setLayers(body.items);
  }, []);

  const connection = useRealtime({
    port: realtimePort,
    topic: "geospatial-layers",
    onEvent: () => {
      void refreshLayers();
      void loadFeatures();
    },
  });

  const project = useCallback(
    (lon: number, lat: number): [number, number] => {
      const lonSpan = bounds.maxLon - bounds.minLon;
      const latSpan = bounds.maxLat - bounds.minLat;
      return [
        ((lon - bounds.minLon) / lonSpan) * WIDTH,
        ((bounds.maxLat - lat) / latSpan) * HEIGHT,
      ];
    },
    [bounds],
  );

  function geometryNode(geometry: MapFeature["geometry"], key: string): ReactNode {
    switch (geometry.type) {
      case "Point": {
        const position = asPosition(geometry.coordinates);
        if (!position) return null;
        const [x, y] = project(...position);
        return <circle key={key} cx={x} cy={y} r={5} />;
      }
      case "MultiPoint": {
        if (!Array.isArray(geometry.coordinates)) return null;
        return geometry.coordinates.map((point, index) => {
          const position = asPosition(point);
          if (!position) return null;
          const [x, y] = project(...position);
          return <circle key={`${key}-${index}`} cx={x} cy={y} r={4} />;
        });
      }
      case "LineString":
      case "MultiLineString": {
        const lines =
          geometry.type === "LineString"
            ? toLines([geometry.coordinates])
            : toLines(geometry.coordinates);
        return lines.map((line, index) => (
          <polyline
            key={`${key}-${index}`}
            points={line.map(([lon, lat]) => project(lon, lat).join(",")).join(" ")}
          />
        ));
      }
      case "Polygon":
      case "MultiPolygon": {
        const polygons =
          geometry.type === "Polygon"
            ? toRings([geometry.coordinates])
            : toRings(geometry.coordinates);
        return polygons.map((rings, index) => (
          <path
            key={`${key}-${index}`}
            fillRule="evenodd"
            d={rings
              .map(
                (ring) =>
                  `M ${ring.map(([lon, lat]) => project(lon, lat).join(" ")).join(" L ")} Z`,
              )
              .join(" ")}
          />
        ));
      }
      default:
        return null;
    }
  }

  function pan(dx: number, dy: number) {
    const lonSpan = bounds.maxLon - bounds.minLon;
    const latSpan = bounds.maxLat - bounds.minLat;
    setCenter((current) => ({
      lon: Math.max(-170, Math.min(170, current.lon + dx * lonSpan * 0.25)),
      lat: Math.max(-80, Math.min(80, current.lat + dy * latSpan * 0.25)),
    }));
  }

  return (
    <div className="stack">
      <div className="map-toolbar">
        <label className="field">
          <span>Layer</span>
          <select
            value={selectedLayerId ?? ""}
            onChange={(event) => {
              const id = event.target.value || null;
              setSelectedLayerId(id);
              const layer = layers.find((item) => item.id === id);
              if (layer) setCenter(centerOfLayer(layer));
            }}
          >
            {layers.length === 0 ? <option value="">No layers</option> : null}
            {layers.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.name} ({layer.featureCount})
              </option>
            ))}
          </select>
        </label>
        <div className="map-zoom" role="group" aria-label="Map navigation">
          <button className="button ghost" onClick={() => pan(0, 1)} aria-label="Pan north">↑</button>
          <button className="button ghost" onClick={() => pan(0, -1)} aria-label="Pan south">↓</button>
          <button className="button ghost" onClick={() => pan(-1, 0)} aria-label="Pan west">←</button>
          <button className="button ghost" onClick={() => pan(1, 0)} aria-label="Pan east">→</button>
          <button className="button ghost" onClick={() => setZoom((z) => Math.min(18, z + 1))} aria-label="Zoom in">+</button>
          <button className="button ghost" onClick={() => setZoom((z) => Math.max(1, z - 1))} aria-label="Zoom out">−</button>
        </div>
        <div className="feed-status">
          <span className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`} aria-hidden="true" />
          <span className="muted">
            {connection === "live" ? "Live layer updates" : connection === "connecting" ? "Connecting…" : "Offline - reconnecting"}
          </span>
        </div>
      </div>

      <div className="map-frame">
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="presentation"
          className={`map-canvas ${selectedLayer ? `map-${selectedLayer.category}` : ""}`}
        >
          <defs>
            <pattern id="grid" width="80" height="80" patternUnits="userSpaceOnUse">
              <path d="M 80 0 L 0 0 0 80" fill="none" stroke="currentColor" strokeWidth="0.5" opacity="0.15" />
            </pattern>
          </defs>
          <rect width={WIDTH} height={HEIGHT} fill="url(#grid)" />
          {features.map((feature) => (
            <g key={feature.id}>{geometryNode(feature.geometry, feature.id)}</g>
          ))}
          <text x={12} y={HEIGHT - 12} className="map-scale">
            {bounds.minLon.toFixed(3)}, {bounds.minLat.toFixed(3)} → {bounds.maxLon.toFixed(3)}, {bounds.maxLat.toFixed(3)} · zoom {zoom}
          </text>
        </svg>
      </div>

      <p className="muted" aria-live="polite">
        {loading
          ? "Loading features…"
          : error
            ? error
            : `${features.length} feature(s) in view${truncated ? " - view truncated, zoom in for more" : ""}`}
      </p>

      <section aria-labelledby="features-heading">
        <h3 id="features-heading">Features in view</h3>
        {features.length === 0 ? (
          <p className="muted">
            {layers.length === 0
              ? "No layers yet. Import GeoJSON through the geospatial API to populate the map."
              : "No features in this viewport."}
          </p>
        ) : (
          <ul className="feature-list">
            {features.map((feature) => (
              <li key={feature.id} className="feature-item">
                <span className="badge">{feature.geometry.type}</span>
                <span className="muted">{feature.id.slice(0, 8)}</span>
                <span className="feature-props">
                  {Object.entries(feature.properties)
                    .slice(0, 4)
                    .map(([key, value]) => `${key}: ${String(value).slice(0, 40)}`)
                    .join(" · ") || "no properties"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
