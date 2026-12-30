"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type {
  GeoJsonGeometry,
  ListTerritorialAssessmentsResponse,
  LocaleCode,
  TerritorialAssessment,
  TerritorialAssessmentStatus,
  TerritorialAssessmentSummary,
  TerritorialAnalysisStatus,
} from "@civitas/contracts";
import { formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { MAP_COLORS } from "@/lib/palette.ts";
import { useRealtime } from "@/lib/use-realtime";
import {
  ANALYSIS_POLL_INTERVAL_MS,
  hasPendingAnalysis,
} from "@/lib/territorial-lifecycle";
import type { BasemapConfig } from "@/lib/env.ts";
import { CivicDataTable } from "./civic/civic-data-table.tsx";
import { CivicMarginRail } from "./civic/civic-margin-rail.tsx";
import { CivicRecordDetail } from "./civic/civic-record-detail.tsx";
import { CivicSectionHeader } from "./civic/civic-section-header.tsx";
import { CivicStatusStamp } from "./civic/civic-status-stamp.tsx";
import { CivicTimeline } from "./civic/civic-timeline.tsx";
import { CivicPagination } from "./civic/civic-pagination.tsx";
import { statusTone } from "@/lib/civic-status";
import { domainLabel } from "@/lib/domain-labels";

type Position = [number, number];

const EMPTY_COLLECTION = { type: "FeatureCollection" as const, features: [] };

function polygonFromVertices(vertices: Position[]): GeoJsonGeometry {
  const ring = [...vertices, vertices[0]!];
  return { type: "Polygon", coordinates: [ring] };
}

function geometryBounds(
  geometry: GeoJsonGeometry,
): [[number, number], [number, number]] | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const visit = (value: unknown): void => {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === "number" && typeof value[1] === "number") {
      minLon = Math.min(minLon, value[0]);
      maxLon = Math.max(maxLon, value[0]);
      minLat = Math.min(minLat, value[1]);
      maxLat = Math.max(maxLat, value[1]);
      return;
    }
    for (const child of value) visit(child);
  };
  visit(geometry.coordinates);
  if (!Number.isFinite(minLon)) return null;
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

function errorMessage(body: unknown, fallback: string): string {
  const candidate = body as { error?: { message?: string } } | null;
  return candidate?.error?.message ?? fallback;
}

export interface TerritorialWorkspaceProps {
  initialAssessments: TerritorialAssessmentSummary[];
  canWrite: boolean;
  basemap: BasemapConfig | null;
  realtimePort: string | null;
  tenantName: string;
  role: string;
}

export function TerritorialWorkspace({
  initialAssessments,
  canWrite,
  basemap,
  realtimePort,
  tenantName,
  role,
}: TerritorialWorkspaceProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [assessments, setAssessments] =
    useState<TerritorialAssessmentSummary[]>(initialAssessments);
  const [selected, setSelected] = useState<TerritorialAssessment | null>(null);
  const [notesDraft, setNotesDraft] = useState("");
  const [vertices, setVertices] = useState<Position[]>([]);
  const [geometry, setGeometry] = useState<GeoJsonGeometry | null>(null);
  const [geojsonText, setGeojsonText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [shownAssessments, setShownAssessments] = useState(6);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const canWriteRef = useRef(canWrite);
  canWriteRef.current = canWrite;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let map: MapLibreMap | null = null;

    void import("maplibre-gl").then((maplibregl) => {
      if (disposed || !containerRef.current) return;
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
            draft: { type: "geojson", data: EMPTY_COLLECTION },
            "draft-points": { type: "geojson", data: EMPTY_COLLECTION },
            selection: { type: "geojson", data: EMPTY_COLLECTION },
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
              id: "selection-fill",
              type: "fill",
              source: "selection",
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: { "fill-color": MAP_COLORS.territorial, "fill-opacity": 0.1 },
            },
            {
              id: "selection-line",
              type: "line",
              source: "selection",
              paint: { "line-color": MAP_COLORS.territorial, "line-width": 2 },
            },
            {
              id: "draft-fill",
              type: "fill",
              source: "draft",
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: { "fill-color": MAP_COLORS.operational, "fill-opacity": 0.22 },
            },
            {
              id: "draft-line",
              type: "line",
              source: "draft",
              paint: { "line-color": MAP_COLORS.operational, "line-width": 2 },
            },
            {
              id: "draft-points",
              type: "circle",
              source: "draft-points",
              paint: {
                "circle-color": MAP_COLORS.operational,
                "circle-radius": 5,
                "circle-stroke-color": MAP_COLORS.stroke,
                "circle-stroke-width": 1,
              },
            },
          ],
        },
        center: [-8.5, 39.6],
        zoom: 6,
        attributionControl: { compact: true },
      });
      map = instance;
      mapRef.current = instance;
      instance.addControl(new maplibregl.NavigationControl(), "top-left");
      instance.addControl(new maplibregl.ScaleControl(), "bottom-left");
      instance.on("load", () => setMapReady(true));
      instance.on("click", (event) => {
        if (!canWriteRef.current) return;
        setGeometry(null);
        setGeojsonText("");
        setVertices((current) => [
          ...current,
          [event.lngLat.lng, event.lngLat.lat],
        ]);
      });
    });

    return () => {
      disposed = true;
      setMapReady(false);
      map?.remove();
      map = null;
      mapRef.current = null;
    };
  }, [basemap]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    const draft = map.getSource("draft") as GeoJSONSource | undefined;
    draft?.setData(
      geometry
        ? { type: "Feature", properties: {}, geometry }
        : EMPTY_COLLECTION,
    );
    const points = map.getSource("draft-points") as GeoJSONSource | undefined;
    points?.setData({
      type: "FeatureCollection",
      features: vertices.map((position) => ({
        type: "Feature" as const,
        properties: {},
        geometry: { type: "Point" as const, coordinates: position },
      })),
    });
  }, [geometry, vertices, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    const selection = map.getSource("selection") as GeoJSONSource | undefined;
    selection?.setData(
      selected
        ? { type: "Feature", properties: {}, geometry: selected.geometry }
        : EMPTY_COLLECTION,
    );
    if (!selected) return;
    const bounds = geometryBounds(selected.geometry);
    if (bounds) {
      map.fitBounds(bounds, { padding: 40, maxZoom: 16, duration: 0 });
    }
  }, [selected, mapReady]);

  const refreshList = useCallback(async () => {
    const response = await fetch("/api/territorial-assessments", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListTerritorialAssessmentsResponse;
    setAssessments(body.items);
  }, []);

  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selected?.id ?? null;

  const loadDetail = useCallback(async (id: string) => {
    setError(null);
    try {
      const response = await fetch(`/api/territorial-assessments/${id}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setError(
          errorMessage(
            await response.json().catch(() => null),
            t("territorial.loadFailed"),
          ),
        );
        return;
      }
      const detail = (await response.json()) as TerritorialAssessment;
      setSelected(detail);
      setNotesDraft(detail.notes ?? "");
    } catch {
      setError(t("territorial.loadNetwork"));
    }
  }, []);

  const connection = useRealtime({
    port: realtimePort,
    topic: "territorial",
    onEvent: () => {
      void refreshList();
      const id = selectedIdRef.current;
      if (id) void loadDetail(id);
    },
  });

  // Realtime can drop events; poll only while something is pending and stop
  // as soon as every visible assessment is terminal.
  const analysisPending = hasPendingAnalysis(assessments, selected);
  useEffect(() => {
    if (!analysisPending) return;
    const timer = setInterval(() => {
      void refreshList();
      const id = selectedIdRef.current;
      if (id) void loadDetail(id);
    }, ANALYSIS_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [analysisPending, refreshList, loadDetail]);

  function finishPolygon(): GeoJsonGeometry | null {
    if (vertices.length < 3) {
      setError(t("territorial.addThreePoints"));
      return null;
    }
    const polygon = polygonFromVertices(vertices);
    setGeometry(polygon);
    setVertices([]);
    return polygon;
  }

  function applyGeojson(): void {
    setError(null);
    try {
      const parsed = JSON.parse(geojsonText) as {
        type?: unknown;
        coordinates?: unknown;
      };
      if (
        (parsed.type !== "Polygon" && parsed.type !== "MultiPolygon") ||
        !Array.isArray(parsed.coordinates)
      ) {
        setError(t("territorial.invalidGeojson"));
        return;
      }
      const next = parsed as GeoJsonGeometry;
      setGeometry(next);
      setVertices([]);
      const bounds = geometryBounds(next);
      if (bounds && mapRef.current) {
        mapRef.current.fitBounds(bounds, {
          padding: 40,
          maxZoom: 16,
          duration: 0,
        });
      }
    } catch {
      setError(t("territorial.invalidJson"));
    }
  }

  function clearDraft(): void {
    setGeometry(null);
    setVertices([]);
    setGeojsonText("");
    setError(null);
  }

  async function createAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    let draft = geometry;
    if (!draft && vertices.length >= 3) {
      draft = polygonFromVertices(vertices);
    }
    if (!draft) {
      setError(t("territorial.draftRequired"));
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/territorial-assessments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          notes: data.get("notes") || undefined,
          geometry: draft,
        }),
      });
      if (!response.ok) {
        setError(
          errorMessage(
            await response.json().catch(() => null),
            t("territorial.createFailed"),
          ),
        );
        return;
      }
      // 202: the request is durable but the analysis runs in the worker. Keep
      // the draft only until the server has accepted it.
      const created = (await response.json()) as TerritorialAssessmentSummary;
      setGeometry(null);
      setVertices([]);
      setGeojsonText("");
      form.reset();
      await refreshList();
      await loadDetail(created.id);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function updateAssessment(input: {
    status?: TerritorialAssessmentStatus;
    notes?: string;
  }): Promise<void> {
    if (!selected) return;
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        `/api/territorial-assessments/${selected.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...input,
            expectedVersion: selected.version,
          }),
        },
      );
      if (!response.ok) {
        setError(
          errorMessage(
            await response.json().catch(() => null),
            t("territorial.updateFailed"),
          ),
        );
        return;
      }
      const updated = (await response.json()) as TerritorialAssessment;
      setSelected(updated);
      setNotesDraft(updated.notes ?? "");
      await refreshList();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function retryAssessment(): Promise<void> {
    if (!selected) return;
    setError(null);
    setPending(true);
    try {
      const response = await fetch(
        `/api/territorial-assessments/${selected.id}/retry`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ expectedVersion: selected.version }),
        },
      );
      if (!response.ok) {
        setError(
          errorMessage(
            await response.json().catch(() => null),
            t("territorial.retryFailed"),
          ),
        );
        return;
      }
      await refreshList();
      await loadDetail(selected.id);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  const draftGeometry =
    geometry ?? (vertices.length >= 3 ? polygonFromVertices(vertices) : null);
  const detailAnalysis = selected?.analysis ?? null;
  const detailCentroid = selected?.centroid ?? null;
  const phaseLabel = (status: TerritorialAnalysisStatus) =>
    t(`territorial.analysisStatus.${status}`);
  const lifecycleEntries = selected?.status
    ? [
        {
          key: "analysis",
          stamp: (
            <CivicStatusStamp tone={statusTone(selected.analysisStatus)}>
              {phaseLabel(selected.analysisStatus)}
            </CivicStatusStamp>
          ),
          title: t("territorial.railAnalysis"),
        },
        {
          key: "review",
          stamp: (
            <CivicStatusStamp tone={statusTone(selected.status)}>
              {domainLabel(
                t,
                "territorialAssessmentStatus",
                selected.status,
              )}
            </CivicStatusStamp>
          ),
          title: t("fields.status"),
          meta: t("common.version", { version: selected.version }),
        },
      ]
    : [];

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenantName}</p>
          <h1>{t("territorial.title")}</h1>
        </header>

        <section
          className="card"
          id="draft-tools"
          aria-labelledby="draft-tools-heading"
        >
          <CivicSectionHeader
            title={
              <span id="draft-tools-heading">{t("territorial.title")}</span>
            }
            description={t("territorial.body")}
            actions={
              <span className="badge">{domainLabel(t, "role", role)}</span>
            }
          />

          <div className="stack">
      <div className="map-toolbar">
        <div className="feed-status">
          <span
            className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`}
            aria-hidden="true"
          />
          <span className="muted">
            {connection === "live"
              ? t("realtime.liveAssessments")
              : connection === "connecting"
                ? t("realtime.connecting")
                : t("realtime.offline")}
          </span>
        </div>
        <button
          className="button ghost"
          type="button"
          onClick={() => void refreshList()}
        >
          {t("territorial.refreshList")}
        </button>
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      <div
        ref={containerRef}
        className="map-canvas-live"
        role="application"
        aria-label={t("territorial.mapLabel")}
        data-map-ready={mapReady}
      />

      {canWrite ? (
        <div className="stack">
          <div className="masthead-actions">
            <button
              className="button ghost"
              type="button"
              disabled={vertices.length < 3}
              onClick={() => {
                finishPolygon();
              }}
            >
              {t("territorial.finishPolygon")}
            </button>
            <button
              className="button ghost"
              type="button"
              disabled={vertices.length === 0}
              onClick={() =>
                setVertices((current) => current.slice(0, -1))
              }
            >
              {t("territorial.undoPoint")}
            </button>
            <button
              className="button ghost"
              type="button"
              onClick={clearDraft}
            >
              {t("territorial.clearDraft")}
            </button>
            <span className="muted" aria-live="polite">
              {vertices.length > 0
                ? t("territorial.pointsPlaced", { count: vertices.length })
                : draftGeometry
                  ? t("territorial.draftReady")
                  : t("territorial.clickToPlace")}
            </span>
          </div>
          <details>
            <summary>{t("territorial.pasteGeometry")}</summary>
            <div className="stack">
              <label className="field">
                <span>{t("territorial.geometryLabel")}</span>
                <textarea
                  rows={4}
                  value={geojsonText}
                  onChange={(event) => setGeojsonText(event.target.value)}
                  placeholder='{"type":"Polygon","coordinates":[[[...]]]}'
                />
              </label>
              <div>
                <button
                  className="button ghost"
                  type="button"
                  onClick={applyGeojson}
                >
                  {t("territorial.useGeojson")}
                </button>
              </div>
            </div>
          </details>
        </div>
      ) : (
        <p className="muted">{t("territorial.readOnly")}</p>
      )}

      {canWrite ? (
        <form className="form" onSubmit={createAssessment}>
          <h3>{t("territorial.newAssessment")}</h3>
          <div className="row-form">
            <label className="field grow">
              <span>{t("fields.title")}</span>
              <input name="title" required minLength={3} maxLength={160} />
            </label>
          </div>
          <label className="field">
            <span>{t("territorial.notesOptional")}</span>
            <textarea name="notes" rows={2} maxLength={5000} />
          </label>
          <div>
            <button className="button" type="submit" disabled={pending}>
              {pending ? t("territorial.submitting") : t("territorial.submit")}
            </button>
          </div>
        </form>
      ) : null}
          </div>
        </section>

      <section
        id="assessments"
        className="edition-block"
        aria-labelledby="assessments-heading"
      >
        <div className="card-header">
          <div>
            <h3 id="assessments-heading">{t("territorial.assessmentsHeading")}</h3>
            <p className="muted">{t("territorial.assessmentsBody")}</p>
          </div>
          <span className="badge">{assessments.length}</span>
        </div>
        {assessments.length === 0 ? (
          <p className="muted">{t("territorial.empty")}</p>
        ) : (
          <>
            <ul className="feature-list">
              {assessments.slice(0, shownAssessments).map((assessment) => (
                <li key={assessment.id} className="feature-item">
                  <button
                    className="button ghost"
                    type="button"
                    aria-pressed={selected?.id === assessment.id}
                    onClick={() => void loadDetail(assessment.id)}
                  >
                    {assessment.reference}
                  </button>
                  <strong>{assessment.title}</strong>{" "}
                  <a href={`/territorial/${assessment.id}/certificate`}>
                    {t("territory.openCertificate")}
                  </a>
                  <span className="badge">
                    {assessment.status
                      ? domainLabel(
                          t,
                          "territorialAssessmentStatus",
                          assessment.status,
                        )
                      : t(
                          `territorial.analysisStatus.${assessment.analysisStatus}`,
                        )}
                  </span>
                  <span className="feature-props">
                    {assessment.analysisStatus === "completed" &&
                    assessment.areaM2 !== null &&
                    assessment.layerIntersectionCount !== null &&
                    assessment.riskIntersectionCount !== null
                      ? t("territorial.listMetaCompleted", {
                          area: formatNumber(locale, assessment.areaM2),
                          ha:
                            assessment.areaHa !== null
                              ? formatNumber(locale, assessment.areaHa)
                              : "–",
                          layers: assessment.layerIntersectionCount,
                          risks: assessment.riskIntersectionCount,
                          date: assessment.createdAt.slice(0, 10),
                        })
                      : t("territorial.listMetaPhase", {
                          phase: assessment.analysisStatus,
                          date: assessment.createdAt.slice(0, 10),
                        })}
                  </span>
                </li>
              ))}
            </ul>
            <CivicPagination
              shown={shownAssessments}
              total={assessments.length}
              step={6}
              moreLabel={t("actions.loadMore")}
              onShowMore={() => setShownAssessments((prev) => prev + 6)}
              onShowLess={() => setShownAssessments(6)}
            />
          </>
        )}
      </section>

      {selected ? (
        <CivicRecordDetail
          id="assessment-detail"
          eyebrow={selected.reference}
          title={selected.title}
          stamp={
            <CivicStatusStamp
              tone={statusTone(selected.status ?? selected.analysisStatus)}
            >
              {selected.status
                ? domainLabel(
                    t,
                    "territorialAssessmentStatus",
                    selected.status,
                  )
                : phaseLabel(selected.analysisStatus)}
            </CivicStatusStamp>
          }
          metadata={
            <span>
              {t("dashboard.lastUpdate")}:{" "}
              {formatDateTime(locale, new Date(selected.updatedAt), "UTC")}
            </span>
          }
        >
          {detailAnalysis === null ? (
            <div className="stack" role="status" aria-live="polite">
              <p>
                {selected.analysisStatus === "queued"
                  ? t("territorial.detailQueued")
                  : selected.analysisStatus === "processing"
                    ? t("territorial.detailProcessing")
                    : t("territorial.detailFailed")}
              </p>
              {selected.analysisError ? (
                <p className="alert" role="alert">
                  {selected.analysisError}
                </p>
              ) : null}
              {selected.analysisStatus === "failed" && canWrite ? (
                <div>
                  <button
                    className="button"
                    type="button"
                    disabled={pending}
                    onClick={() => void retryAssessment()}
                  >
                    {t("territorial.retryAnalysis")}
                  </button>
                </div>
              ) : null}
              <p className="muted">
                {t("common.version", { version: selected.version })}
              </p>
            </div>
          ) : (
            <>
          <dl className="resource-list">
            <div className="resource-item">
              <dt>{t("territorial.area")}</dt>
              <dd>
                {t("territorial.areaValue", {
                  area:
                    selected.areaM2 !== null
                      ? formatNumber(locale, selected.areaM2)
                      : "–",
                  ha:
                    selected.areaHa !== null
                      ? formatNumber(locale, selected.areaHa)
                      : "–",
                })}
              </dd>
            </div>
            {detailCentroid ? (
              <>
                <div className="resource-item">
                  <dt>{t("territorial.centroid")}</dt>
                  <dd>
                    {t("territorial.eastingNorthing", {
                      easting: formatNumber(locale, detailCentroid.easting),
                      northing: formatNumber(locale, detailCentroid.northing),
                    })}
                  </dd>
                </div>
                <div className="resource-item">
                  <dt>{t("territorial.wgs84Centroid")}</dt>
                  <dd>
                    {detailCentroid.lat.toFixed(5)},{" "}
                    {detailCentroid.lon.toFixed(5)}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>

          {selected.notes ? (
            <p className="muted">
              {t("territorial.notes", { notes: selected.notes })}
            </p>
          ) : null}

          <section aria-labelledby="layer-overlaps-heading">
            <h3 id="layer-overlaps-heading">
              {t("territorial.layerOverlapsHeading")}
            </h3>
            {detailAnalysis.limits?.layerTruncated ? (
              <p className="alert">
                {t("territorial.layerTruncated", {
                  limit: detailAnalysis.limits.layerLimit,
                })}
              </p>
            ) : null}
            {detailAnalysis.layerIntersections.length === 0 ? (
              <p className="muted">{t("territorial.noLayerOverlaps")}</p>
            ) : (
              <CivicDataTable
                label={t("territorial.layerTableLabel")}
                caption={t("territorial.layerTableCaption")}
                columns={[
                  { key: "layer", header: t("fields.layer") },
                  { key: "feature", header: t("territorial.columnFeature") },
                  { key: "area", header: t("territorial.columnArea") },
                  { key: "share", header: t("territorial.columnShare") },
                ]}
                rows={detailAnalysis.layerIntersections.map((hit) => ({
                  key: `${hit.layerId}:${hit.featureId}`,
                  cells: [
                    <>
                      {hit.layerName}{" "}
                      <span className="muted">
                        ({domainLabel(t, "layerCategory", hit.layerCategory)})
                      </span>
                    </>,
                    hit.label ?? hit.featureId.slice(0, 8),
                    formatNumber(locale, hit.areaM2),
                    formatPercent(locale, hit.percent),
                  ],
                }))}
              />
            )}
          </section>

          <section aria-labelledby="risk-overlaps-heading">
            <h3 id="risk-overlaps-heading">
              {t("territorial.riskOverlapsHeading")}
            </h3>
            {detailAnalysis.limits?.riskTruncated ? (
              <p className="alert">
                {t("territorial.riskTruncated", {
                  limit: detailAnalysis.limits.riskLimit,
                })}
              </p>
            ) : null}
            {detailAnalysis.riskIntersections.length === 0 ? (
              <p className="muted">{t("territorial.noRiskOverlaps")}</p>
            ) : (
              <CivicDataTable
                label={t("territorial.riskTableLabel")}
                caption={t("territorial.riskTableCaption")}
                columns={[
                  { key: "risk", header: t("territorial.columnRisk") },
                  { key: "category", header: t("fields.category") },
                  { key: "level", header: t("territorial.columnLevel") },
                  { key: "area", header: t("territorial.columnArea") },
                  { key: "share", header: t("territorial.columnShare") },
                ]}
                rows={detailAnalysis.riskIntersections.map((hit) => ({
                  key: hit.riskId,
                  cells: [
                    hit.name,
                    domainLabel(t, "riskCategory", hit.category),
                    <span
                      key="level"
                      className={`severity severity-${hit.riskLevel === "critical" ? "critical" : hit.riskLevel === "high" ? "high" : hit.riskLevel === "medium" ? "medium" : "low"}`}
                    >
                      {domainLabel(t, "riskLevel", hit.riskLevel)}
                    </span>,
                    formatNumber(locale, hit.areaM2),
                    formatPercent(locale, hit.percent),
                  ],
                }))}
              />
            )}
          </section>
            </>
          )}

          {canWrite && detailAnalysis !== null ? (
            <div className="stack">
              <div className="row-form">
                {selected.status === "completed" ? (
                  <button
                    className="button"
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      void updateAssessment({ status: "reviewed" })
                    }
                  >
                    {t("territorial.markReviewed")}
                  </button>
                ) : null}
                {selected.status !== null && selected.status !== "archived" ? (
                  <button
                    className="button ghost"
                    type="button"
                    disabled={pending}
                    onClick={() => void updateAssessment({ status: "archived" })}
                  >
                    {t("actions.archive")}
                  </button>
                ) : null}
              </div>
              <label className="field">
                <span>{t("territorial.reviewNotes")}</span>
                <textarea
                  rows={2}
                  maxLength={5000}
                  value={notesDraft}
                  onChange={(event) => setNotesDraft(event.target.value)}
                />
              </label>
              <div className="masthead-actions">
                <button
                  className="button ghost"
                  type="button"
                  disabled={
                    pending || notesDraft === (selected.notes ?? "")
                  }
                  onClick={() =>
                    void updateAssessment({ notes: notesDraft })
                  }
                >
                  {t("territorial.saveNotes")}
                </button>
                <span className="muted">
                  {t("common.version", { version: selected.version })}
                </span>
              </div>
            </div>
          ) : null}

          <CivicTimeline
            label={t("territorial.lifecycle")}
            entries={lifecycleEntries}
          />
        </CivicRecordDetail>
      ) : null}
      </main>
      <CivicMarginRail
        label={t("territorial.railLabel")}
        entries={[
          {
            label: t("dashboard.sections"),
            value: (
              <>
                <a href="#draft-tools">{t("territorial.draftTools")}</a>
                {" · "}
                <a href="#assessments">
                  {t("territorial.assessmentsHeading")}
                </a>
                {selected ? (
                  <>
                    {" · "}
                    <a href="#assessment-detail">{selected.reference}</a>
                  </>
                ) : null}
              </>
            ),
          },
          {
            label: t("territorial.railSelection"),
            value: selected
              ? `${selected.reference} · ${selected.title}`
              : t("territorial.railDraft"),
          },
          {
            label: t("recordRail.version"),
            value: selected ? selected.version : "–",
          },
          {
            label: t("territorial.railAnalysis"),
            value: selected ? phaseLabel(selected.analysisStatus) : "–",
          },
        ]}
      />
    </>
  );
}
