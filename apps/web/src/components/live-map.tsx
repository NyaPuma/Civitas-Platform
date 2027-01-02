"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  Map as MapLibreMap,
  Marker as MapLibreMarker,
} from "maplibre-gl";
import type * as MapLibreGL from "maplibre-gl";
import type {
  LocaleCode,
  PublicRisk,
  PublicSupportPoint,
} from "@civitas/contracts";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { domainLabel } from "@/lib/domain-labels";
import type { BasemapConfig } from "@/lib/env.ts";
import { formatDateTime } from "@/lib/format";
import { isLatestResponse } from "@/lib/latest-response";
import { MAP_COLORS } from "@/lib/palette.ts";
import {
  EVENT_PIN_CLASS,
  fetchPublicEventPins,
  fetchPublicPins,
  pinMarkerClass,
  type EventPinView,
  type PublicPinView,
} from "@/lib/public-pins";
import { useRealtime } from "@/lib/use-realtime";

export interface LiveMapProps {
  basemap: BasemapConfig | null;
  realtimePort: string | null;
  /** Signed-out visitors use the anonymous host-scoped hint connection. */
  anonymous?: boolean;
  /** Optional public layers rendered under the HTML pins. */
  supportPoints?: PublicSupportPoint[];
  risks?: PublicRisk[];
  /**
   * "embedded" (default): tall map section inside the page flow.
   * "stage": the map fills the viewport and the header/register float
   * over it as glass panels (public map page).
   */
  variant?: "embedded" | "stage";
}

type MapLibreModule = typeof MapLibreGL;

/** Pane center used until the first pins arrive (mirrors the map explorer). */
const FALLBACK_CENTER: [number, number] = [-8.5, 39.6];

function eventPinElement(view: EventPinView, label: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = EVENT_PIN_CLASS;
  element.dataset.eventId = view.id;
  // A marker is a labelled graphic; aria-label needs a role to be permitted.
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", label);
  element.title = label;
  const dot = document.createElement("span");
  dot.className = "live-pin-dot";
  dot.setAttribute("aria-hidden", "true");
  element.append(dot);
  return element;
}

function pinElement(view: PublicPinView, label: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = pinMarkerClass(view);
  element.dataset.reference = view.reference;
  element.dataset.severity = view.severity;
  // A marker is a labelled graphic; aria-label needs a role to be permitted.
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", label);
  element.title = label;
  const dot = document.createElement("span");
  dot.className = "live-pin-dot";
  dot.setAttribute("aria-hidden", "true");
  element.append(dot);
  if (view.pulses) {
    const ring = document.createElement("span");
    ring.className = "live-pin-ring";
    ring.setAttribute("aria-hidden", "true");
    element.append(ring);
  }
  return element;
}

/**
 * The live map: MapLibre with HTML pulse markers over the sanitized public
 * pin projection, plus the register beside it. Hint messages carry no data,
 * so every hint (debounced) refetches the authoritative projection; a pin
 * the projection no longer returns simply disappears.
 */
export function LiveMap({
  basemap,
  realtimePort,
  anonymous,
  supportPoints,
  risks,
  variant = "embedded",
}: LiveMapProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [pins, setPins] = useState<PublicPinView[]>([]);
  const [eventPins, setEventPins] = useState<EventPinView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const moduleRef = useRef<MapLibreModule | null>(null);
  const markersRef = useRef(new Map<string, MapLibreMarker>());
  const eventMarkersRef = useRef(new Map<string, MapLibreMarker>());
  const fittedRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSequenceRef = useRef(0);
  const [mapReady, setMapReady] = useState(false);

  const refresh = useCallback(async () => {
    const requestId = ++refreshSequenceRef.current;
    const views = await fetchPublicPins();
    // A slow older response must not resurrect a pin a newer one dropped.
    if (!isLatestResponse(requestId, refreshSequenceRef.current)) return;
    if (views === null) {
      setLoadFailed(true);
      return;
    }
    setLoadFailed(false);
    setLoaded(true);
    setPins(views);
  }, []);

  // Events have no realtime outbox this phase: refresh on load, window
  // focus and (re)connect only.
  const refreshEvents = useCallback(async () => {
    const views = await fetchPublicEventPins();
    if (views !== null) setEventPins(views);
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => void refresh(), 250);
  }, [refresh]);

  useEffect(() => {
    void refresh();
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [refresh]);

  const connection = useRealtime({
    port: realtimePort,
    topic: "public-map",
    anonymous,
    onEvent: scheduleRefresh,
  });

  useEffect(() => {
    void refreshEvents();
    const onFocus = () => void refreshEvents();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshEvents]);

  // Keep the GL canvas matched to its container when layout changes
  // (stage resize, orientation, panel toggles).
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !mapReady) return;
    const observer = new ResizeObserver(() => {
      mapRef.current?.resize();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [mapReady]);

  useEffect(() => {
    if (connection === "live") void refreshEvents();
  }, [connection, refreshEvents]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let map: MapLibreMap | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (disposed || !containerRef.current) return;
      moduleRef.current = maplibregl;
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
            ...(supportPoints && supportPoints.length > 0
              ? {
                  "public-support": {
                    type: "geojson" as const,
                    data: {
                      type: "FeatureCollection" as const,
                      features: supportPoints.map((point) => ({
                        type: "Feature" as const,
                        geometry: {
                          type: "Point" as const,
                          coordinates: [point.lon, point.lat],
                        },
                        properties: { name: point.name, kind: point.kind },
                      })),
                    },
                  },
                }
              : {}),
            ...(risks && risks.length > 0
              ? {
                  "public-risks": {
                    type: "geojson" as const,
                    data: {
                      type: "FeatureCollection" as const,
                      features: risks.map((risk) => ({
                        type: "Feature" as const,
                        geometry: risk.geometry,
                        properties: {
                          name: risk.name,
                          riskLevel: risk.riskLevel,
                        },
                      })),
                    },
                  },
                }
              : {}),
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
            ...(risks && risks.length > 0
              ? [
                  {
                    id: "public-risks-fill",
                    type: "fill" as const,
                    source: "public-risks",
                    paint: {
                      "fill-color": [
                        "match",
                        ["get", "riskLevel"],
                        "critical",
                        "#b42318",
                        "high",
                        "#dc6803",
                        "medium",
                        "#b54708",
                        "#027a48",
                      ] as never,
                      "fill-opacity": 0.18,
                    },
                  },
                ]
              : []),
            ...(supportPoints && supportPoints.length > 0
              ? [
                  {
                    id: "public-support-circles",
                    type: "circle" as const,
                    source: "public-support",
                    paint: {
                      "circle-color": "#027a48",
                      "circle-radius": 6,
                      "circle-stroke-color": "#ffffff",
                      "circle-stroke-width": 1.5,
                    },
                  },
                ]
              : []),
          ],
        },
        center: FALLBACK_CENTER,
        zoom: 6,
        attributionControl: false,
      });
      map = instance;
      mapRef.current = instance;
      // Bottom-left keeps the legally required attribution clear of the
      // floating register panel on the right.
      instance.addControl(
        new maplibregl.AttributionControl({ compact: true }),
        "bottom-left",
      );
      instance.addControl(new maplibregl.NavigationControl(), "top-left");
      instance.addControl(new maplibregl.ScaleControl(), "bottom-left");
      instance.on("load", () => {
        if (!disposed) setMapReady(true);
        // The container can still be settling (fonts, stage layout) when
        // MapLibre first measures it; re-measure on the next frame.
        requestAnimationFrame(() => {
          if (!disposed) instance.resize();
        });
      });
    });

    return () => {
      disposed = true;
      for (const marker of markersRef.current.values()) marker.remove();
      markersRef.current.clear();
      for (const marker of eventMarkersRef.current.values()) marker.remove();
      eventMarkersRef.current.clear();
      map?.remove();
      map = null;
      mapRef.current = null;
      setMapReady(false);
    };
  }, [basemap, supportPoints, risks]);

  // Reconcile HTML markers with the current pins: add new, update moved or
  // reclassified pins, remove pins the projection no longer returns.
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = moduleRef.current;
    if (!map || !maplibregl || !mapReady) return;

    const seen = new Set<string>();
    for (const view of pins) {
      seen.add(view.reference);
      const label = `${domainLabel(t, "incidentType", view.type)} · ${domainLabel(t, "incidentSeverity", view.severity)}`;
      let marker = markersRef.current.get(view.reference);
      if (!marker) {
        marker = new maplibregl.Marker({ element: pinElement(view, label) })
          .setLngLat([view.lon, view.lat])
          .addTo(map);
        markersRef.current.set(view.reference, marker);
      } else {
        marker.setLngLat([view.lon, view.lat]);
        const element = marker.getElement();
        element.className = pinMarkerClass(view);
        element.dataset.severity = view.severity;
        element.setAttribute("aria-label", label);
        element.title = label;
        // Severity may have changed; rebuild so the ring tracks pulsing.
        element.replaceChildren(...pinElement(view, label).childNodes);
      }
    }
    for (const [reference, marker] of markersRef.current) {
      if (!seen.has(reference)) {
        marker.remove();
        markersRef.current.delete(reference);
      }
    }

    if (!fittedRef.current && pins.length > 0) {
      fittedRef.current = true;
      const bounds = pins.reduce(
        (acc, view) => acc.extend([view.lon, view.lat]),
        new maplibregl.LngLatBounds(),
      );
      map.fitBounds(bounds, { padding: 48, maxZoom: 12 });
    }
  }, [pins, mapReady, t]);

  // Static event markers, reconciled like incident pins but never pulsing.
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = moduleRef.current;
    if (!map || !maplibregl || !mapReady) return;

    const seen = new Set<string>();
    for (const view of eventPins) {
      seen.add(view.id);
      const label = `${view.title} · ${domainLabel(t, "eventCategory", view.category)}`;
      let marker = eventMarkersRef.current.get(view.id);
      if (!marker) {
        marker = new maplibregl.Marker({
          element: eventPinElement(view, label),
        })
          .setLngLat([view.lon, view.lat])
          .addTo(map);
        eventMarkersRef.current.set(view.id, marker);
      } else {
        marker.setLngLat([view.lon, view.lat]);
        const element = marker.getElement();
        element.setAttribute("aria-label", label);
        element.title = label;
      }
    }
    for (const [id, marker] of eventMarkersRef.current) {
      if (!seen.has(id)) {
        marker.remove();
        eventMarkersRef.current.delete(id);
      }
    }

    if (!fittedRef.current && eventPins.length > 0) {
      fittedRef.current = true;
      const bounds = eventPins.reduce(
        (acc, view) => acc.extend([view.lon, view.lat]),
        new maplibregl.LngLatBounds(),
      );
      map.fitBounds(bounds, { padding: 48, maxZoom: 12 });
    }
  }, [eventPins, mapReady, t]);

  return (
    <section
      className={`live-map-section live-map-${variant}`}
      aria-labelledby="live-map-heading"
    >
      <CivicSectionHeader
        title={<span id="live-map-heading">{t("liveMap.title")}</span>}
        description={t("liveMap.body")}
        actions={
          <span className="feed-status">
            <span
              className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`}
              aria-hidden="true"
            />
            <span className="muted">
              {connection === "live"
                ? t("realtime.liveMapUpdates")
                : connection === "connecting"
                  ? t("realtime.connectingUpdates")
                  : t("realtime.offlineUpdates")}
            </span>
          </span>
        }
      />

      <div className="live-map-grid">
        <div
          ref={containerRef}
          className="map-canvas-live live-map-canvas"
          role="application"
          aria-label={t("liveMap.canvasLabel")}
          data-map-ready={mapReady}
        />

        <aside className="live-register" aria-labelledby="live-register-heading">
          <h3 id="live-register-heading">{t("liveMap.registerTitle")}</h3>
          {pins.length === 0 && eventPins.length === 0 ? (
            loadFailed ? (
              <p className="alert" role="alert">
                {t("liveMap.loadFailed")}
              </p>
            ) : (
              <p className="muted">
                {loaded ? t("liveMap.noPins") : t("realtime.connectingUpdates")}
              </p>
            )
          ) : pins.length === 0 ? null : (
            <ul className="live-register-list">
              {pins.map((view) => (
                <li key={view.reference} data-pin-reference={view.reference}>
                  <Link className="live-register-row" href="/alerts">
                    <span className="live-register-type">
                      {domainLabel(t, "incidentType", view.type)}
                    </span>
                    <span className={`severity severity-${view.severity}`}>
                      {domainLabel(t, "incidentSeverity", view.severity)}
                    </span>
                    <time
                      className="muted"
                      dateTime={view.updatedAt}
                    >
                      {t("liveMap.updatedAt", {
                        date: formatDateTime(
                          locale,
                          new Date(view.updatedAt),
                          "UTC",
                        ),
                      })}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {eventPins.length > 0 ? (
            <>
              <h3>{t("liveMap.eventsTitle")}</h3>
              <ul className="live-register-list">
                {eventPins.map((view) => (
                  <li key={view.id} data-event-id={view.id}>
                    <Link className="live-register-row" href="/events">
                      <span className="live-register-type">{view.title}</span>
                      <span className="badge">
                        {domainLabel(t, "eventCategory", view.category)}
                      </span>
                      <time className="muted" dateTime={view.startsAt}>
                        {formatDateTime(
                          locale,
                          new Date(view.startsAt),
                          "UTC",
                        )}
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
