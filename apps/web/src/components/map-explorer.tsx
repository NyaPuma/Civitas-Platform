"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  Layer,
  ListSupportPointsResponse,
  SupportPoint,
} from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";
import type { BasemapConfig } from "@/lib/env.ts";
import { supportPointColor } from "@/lib/support-points-map";
import { MapCanvas, type Viewport } from "./map-canvas";

interface MapFeature {
  type: "Feature";
  id: string;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown>;
}

export interface MapExplorerProps {
  initialLayers: Layer[];
  supportPoints: SupportPoint[];
  basemap: BasemapConfig | null;
  realtimePort: string | null;
}

export function MapExplorer({
  initialLayers,
  supportPoints,
  basemap,
  realtimePort,
}: MapExplorerProps) {
  const [layers, setLayers] = useState<Layer[]>(initialLayers);
  const [supportPointsState, setSupportPointsState] =
    useState<SupportPoint[]>(supportPoints);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    initialLayers[0]?.id ?? null,
  );
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedLayer = layers.find((layer) => layer.id === selectedLayerId);

  const onViewportChange = useCallback((next: Viewport) => {
    setViewport(next);
  }, []);

  const loadFeatures = useCallback(async () => {
    if (!selectedLayerId || !viewport) {
      setFeatures([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        layerId: selectedLayerId,
        bbox: viewport.bbox.join(","),
        zoom: String(viewport.zoom),
        limit: "200",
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
  }, [selectedLayerId, viewport]);

  useEffect(() => {
    const timer = setTimeout(() => void loadFeatures(), 250);
    return () => clearTimeout(timer);
  }, [loadFeatures]);

  const refreshLayers = useCallback(async () => {
    const response = await fetch("/api/geospatial/layers", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as { items: Layer[] };
    setLayers(body.items);
  }, []);

  const refreshSupportPoints = useCallback(async () => {
    const response = await fetch("/api/support-points", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListSupportPointsResponse;
    setSupportPointsState(body.items);
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshLayers(), refreshSupportPoints()]);
    await loadFeatures();
  }, [loadFeatures, refreshLayers, refreshSupportPoints]);

  const connection = useRealtime({
    port: realtimePort,
    topic: "geospatial-layers",
    onEvent: () => {
      void refreshLayers();
      void loadFeatures();
    },
  });

  useRealtime({
    port: realtimePort,
    topic: "support-points",
    onEvent: () => void refreshSupportPoints(),
  });

  return (
    <div className="stack">
      <div className="map-toolbar">
        <label className="field">
          <span>Layer</span>
          <select
            value={selectedLayerId ?? ""}
            onChange={(event) => setSelectedLayerId(event.target.value || null)}
          >
            {layers.length === 0 ? <option value="">No layers</option> : null}
            {layers.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.name} ({layer.featureCount})
              </option>
            ))}
          </select>
        </label>
        <div className="masthead-actions">
          <div className="feed-status">
            <span
              className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`}
              aria-hidden="true"
            />
            <span className="muted">
              {connection === "live"
                ? "Live layer updates"
                : connection === "connecting"
                  ? "Connecting…"
                  : "Offline - reconnecting"}
            </span>
          </div>
          <button className="button ghost" type="button" onClick={() => void refreshAll()}>
            Refresh data
          </button>
        </div>
      </div>

      <MapCanvas
        key={selectedLayer?.id ?? "none"}
        layer={selectedLayer ?? null}
        supportPoints={supportPointsState}
        basemap={basemap}
        onViewportChange={onViewportChange}
      />

      <p className="muted" aria-live="polite">
        {loading
          ? "Loading features…"
          : error
            ? error
            : viewport
              ? `${features.length} feature(s) in view${truncated ? " - view truncated, zoom in for more" : ""}`
              : "Move the map to list features."}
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

      <section aria-labelledby="support-points-heading">
        <h3 id="support-points-heading">Support points</h3>
        {supportPointsState.length === 0 ? (
          <p className="muted">No support points registered.</p>
        ) : (
          <>
            <ul className="legend">
              {[...new Set(supportPointsState.map((point) => point.kind))].map((kind) => (
                <li key={kind} className="legend-item">
                  <span
                    className="legend-swatch"
                    style={{ background: supportPointColor(kind) }}
                    aria-hidden="true"
                  />
                  {kind.replace("_", " ")}
                </li>
              ))}
            </ul>
            <ul className="feature-list">
              {supportPointsState.map((point) => (
                <li key={point.id} className="feature-item">
                  <span className="badge">{point.kind.replace("_", " ")}</span>
                  <strong>{point.name}</strong>
                  <span className="feature-props">
                    {point.address ?? "Address not published"}
                    {point.capacity !== null ? ` · capacity ${point.capacity}` : ""}
                    {` · ${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
