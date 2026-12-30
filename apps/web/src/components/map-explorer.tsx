"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  Layer,
  ListSupportPointsResponse,
  LocaleCode,
  SupportPoint,
} from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { useRealtime } from "@/lib/use-realtime";
import type { BasemapConfig } from "@/lib/env.ts";
import { supportPointColor, supportPointKindKey } from "@/lib/support-points-map";
import { MapCanvas, type Viewport } from "./map-canvas";
import { CivicMarginRail } from "./civic/civic-margin-rail.tsx";
import { CivicSectionHeader } from "./civic/civic-section-header.tsx";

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
  compareBasemap?: BasemapConfig | null;
  realtimePort: string | null;
  tenantName: string;
  role: string;
}

export function MapExplorer({
  initialLayers,
  supportPoints,
  basemap,
  compareBasemap,
  realtimePort,
  tenantName,
  role,
}: MapExplorerProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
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
  const [compare, setCompare] = useState(false);
  const [compareOpacity, setCompareOpacity] = useState(0.7);
  const [extrude, setExtrude] = useState(false);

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
        setError(t("map.loadFeaturesFailed"));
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
      setError(t("map.loadFeaturesNetwork"));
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
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenantName}</h1>
        </header>

        <section className="card" aria-labelledby="map-heading">
          <CivicSectionHeader
            title={<span id="map-heading">{t("map.title")}</span>}
            description={t("map.body")}
            actions={
              <span className="badge">{domainLabel(t, "role", role)}</span>
            }
          />

          <div className="stack">
      <div className="map-toolbar">
        <label className="field">
          <span>{t("fields.layer")}</span>
          <select
            value={selectedLayerId ?? ""}
            onChange={(event) => setSelectedLayerId(event.target.value || null)}
          >
            {layers.length === 0 ? (
              <option value="">{t("map.noLayersOption")}</option>
            ) : null}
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
                ? t("realtime.liveLayers")
                : connection === "connecting"
                  ? t("realtime.connecting")
                  : t("realtime.offline")}
            </span>
          </div>
          <button className="button ghost" type="button" onClick={() => void refreshAll()}>
            {t("map.refreshData")}
          </button>
          {compareBasemap ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={compare}
                  onChange={(event) => setCompare(event.target.checked)}
                />{" "}
                {t("map.compare")}
              </label>
              {compare ? (
                <label>
                  {t("map.compareOpacity")}
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={compareOpacity}
                    onChange={(event) => setCompareOpacity(Number(event.target.value))}
                  />
                </label>
              ) : null}
            </>
          ) : null}
          <label>
            <input
              type="checkbox"
              checked={extrude}
              onChange={(event) => setExtrude(event.target.checked)}
            />{" "}
            {t("map.extrude3d")}
          </label>
        </div>
      </div>

      <MapCanvas
        key={selectedLayer?.id ?? "none"}
        layer={selectedLayer ?? null}
        supportPoints={supportPointsState}
        basemap={basemap}
        compareBasemap={compare ? (compareBasemap ?? null) : null}
        compareOpacity={compareOpacity}
        extrude={extrude}
        onViewportChange={onViewportChange}
      />

      <p className="muted" aria-live="polite">
        {loading
          ? t("map.loadingFeatures")
          : error
            ? error
            : viewport
              ? t("map.featuresInView", {
                  count: features.length,
                  truncated: truncated ? "yes" : "no",
                })
              : t("map.moveMap")}
      </p>

      <section aria-labelledby="features-heading">
        <h3 id="features-heading">{t("map.featuresHeading")}</h3>
        {features.length === 0 ? (
          <p className="muted">
            {layers.length === 0 ? t("map.noLayers") : t("map.noFeatures")}
          </p>
        ) : (
          <ul className="feature-list">
            {features.map((feature) => (
              <li key={feature.id} className="feature-item">
                <span className="badge">
                  {domainLabel(t, "geometryType", feature.geometry.type)}
                </span>
                <span className="muted">{feature.id.slice(0, 8)}</span>
                <span className="feature-props">
                  {Object.entries(feature.properties)
                    .slice(0, 4)
                    .map(([key, value]) => `${key}: ${String(value).slice(0, 40)}`)
                    .join(" · ") || t("map.noProperties")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="support-points-heading">
        <h3 id="support-points-heading">{t("supportPoints.title")}</h3>
        {supportPointsState.length === 0 ? (
          <p className="muted">{t("supportPoints.noneRegistered")}</p>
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
                  {t(supportPointKindKey(kind))}
                </li>
              ))}
            </ul>
            <ul className="feature-list">
              {supportPointsState.map((point) => (
                <li key={point.id} className="feature-item">
                  <span className="badge">{t(supportPointKindKey(point.kind))}</span>
                  <strong>{point.name}</strong>
                  <span className="feature-props">
                    {t("supportPoints.pointMeta", {
                      address: point.address ?? "none",
                      capacity:
                        point.capacity !== null
                          ? formatNumber(locale, point.capacity)
                          : "none",
                    })}
                    {` · ${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
          </div>
        </section>
      </main>
      <CivicMarginRail
        label={t("map.railLabel")}
        entries={[
          {
            label: t("fields.layer"),
            value: selectedLayer
              ? `${selectedLayer.name} (${selectedLayer.featureCount})`
              : t("map.noLayersOption"),
          },
          {
            label: t("recordRail.viewport"),
            value: viewport
              ? `z${viewport.zoom} · ${viewport.bbox
                  .map((value) => value.toFixed(3))
                  .join(", ")}`
              : "–",
          },
          {
            label: t("map.featuresHeading"),
            value: t("map.featuresInView", {
              count: features.length,
              truncated: truncated ? "yes" : "no",
            }),
          },
          {
            label: t("supportPoints.title"),
            value: supportPointsState.length,
          },
        ]}
      />
    </>
  );
}
