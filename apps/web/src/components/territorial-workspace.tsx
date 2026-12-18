"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type {
  GeoJsonGeometry,
  ListTerritorialAssessmentsResponse,
  TerritorialAssessment,
  TerritorialAssessmentStatus,
  TerritorialAssessmentSummary,
} from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";
import {
  ANALYSIS_POLL_INTERVAL_MS,
  analysisPhaseLabel,
  hasPendingAnalysis,
} from "@/lib/territorial-lifecycle";
import type { BasemapConfig } from "@/lib/env.ts";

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
}

export function TerritorialWorkspace({
  initialAssessments,
  canWrite,
  basemap,
  realtimePort,
}: TerritorialWorkspaceProps) {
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
              paint: { "background-color": "#eef4ef" },
            },
            ...(basemap
              ? [{ id: "basemap", type: "raster" as const, source: "basemap" }]
              : []),
            {
              id: "selection-fill",
              type: "fill",
              source: "selection",
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: { "fill-color": "#9a4a12", "fill-opacity": 0.1 },
            },
            {
              id: "selection-line",
              type: "line",
              source: "selection",
              paint: { "line-color": "#9a4a12", "line-width": 2 },
            },
            {
              id: "draft-fill",
              type: "fill",
              source: "draft",
              filter: ["==", ["geometry-type"], "Polygon"],
              paint: { "fill-color": "#1d6b4f", "fill-opacity": 0.22 },
            },
            {
              id: "draft-line",
              type: "line",
              source: "draft",
              paint: { "line-color": "#1d6b4f", "line-width": 2 },
            },
            {
              id: "draft-points",
              type: "circle",
              source: "draft-points",
              paint: {
                "circle-color": "#1d6b4f",
                "circle-radius": 5,
                "circle-stroke-color": "#ffffff",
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
            "Could not load the assessment",
          ),
        );
        return;
      }
      const detail = (await response.json()) as TerritorialAssessment;
      setSelected(detail);
      setNotesDraft(detail.notes ?? "");
    } catch {
      setError("Network error while loading the assessment.");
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
      setError("Add at least three points on the map to close a polygon.");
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
        setError("Paste a GeoJSON Polygon or MultiPolygon geometry.");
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
      setError("The pasted text is not valid JSON.");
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
      setError(
        "Draw at least three points on the map or paste a GeoJSON polygon first.",
      );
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
            "Could not create the assessment",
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
      setError("Network error. Try again.");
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
            "Could not update the assessment",
          ),
        );
        return;
      }
      const updated = (await response.json()) as TerritorialAssessment;
      setSelected(updated);
      setNotesDraft(updated.notes ?? "");
      await refreshList();
    } catch {
      setError("Network error. Try again.");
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
            "Could not retry the analysis",
          ),
        );
        return;
      }
      await refreshList();
      await loadDetail(selected.id);
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  const draftGeometry =
    geometry ?? (vertices.length >= 3 ? polygonFromVertices(vertices) : null);
  const detailAnalysis = selected?.analysis ?? null;
  const detailCentroid = selected?.centroid ?? null;

  return (
    <div className="stack">
      <div className="map-toolbar">
        <div className="feed-status">
          <span
            className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`}
            aria-hidden="true"
          />
          <span className="muted">
            {connection === "live"
              ? "Live assessment updates"
              : connection === "connecting"
                ? "Connecting…"
                : "Offline - reconnecting"}
          </span>
        </div>
        <button
          className="button ghost"
          type="button"
          onClick={() => void refreshList()}
        >
          Refresh list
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
        aria-label="Interactive map for drawing a territorial assessment polygon."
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
              Finish polygon
            </button>
            <button
              className="button ghost"
              type="button"
              disabled={vertices.length === 0}
              onClick={() =>
                setVertices((current) => current.slice(0, -1))
              }
            >
              Undo point
            </button>
            <button
              className="button ghost"
              type="button"
              onClick={clearDraft}
            >
              Clear draft
            </button>
            <span className="muted" aria-live="polite">
              {vertices.length > 0
                ? `${vertices.length} point(s) placed – finish the polygon or keep clicking to add points.`
                : draftGeometry
                  ? "Draft geometry ready to submit."
                  : "Click the map to place polygon points, or paste GeoJSON below."}
            </span>
          </div>
          <details>
            <summary>Paste GeoJSON geometry</summary>
            <div className="stack">
              <label className="field">
                <span>GeoJSON Polygon or MultiPolygon geometry</span>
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
                  Use GeoJSON
                </button>
              </div>
            </div>
          </details>
        </div>
      ) : (
        <p className="muted">
          You have read-only access to territorial assessments.
        </p>
      )}

      {canWrite ? (
        <form className="form" onSubmit={createAssessment}>
          <h3>New assessment</h3>
          <div className="row-form">
            <label className="field grow">
              <span>Title</span>
              <input name="title" required minLength={3} maxLength={160} />
            </label>
          </div>
          <label className="field">
            <span>Notes (optional)</span>
            <textarea name="notes" rows={2} maxLength={5000} />
          </label>
          <div>
            <button className="button" type="submit" disabled={pending}>
              {pending ? "Submitting…" : "Submit for analysis"}
            </button>
          </div>
        </form>
      ) : null}

      <section aria-labelledby="assessments-heading">
        <div className="card-header">
          <div>
            <h3 id="assessments-heading">Assessments</h3>
            <p className="muted">
              Tenant-scoped site analyses. Results are snapshots of the layers
              and risks at the time of analysis.
            </p>
          </div>
          <span className="badge">{assessments.length}</span>
        </div>
        {assessments.length === 0 ? (
          <p className="muted">No territorial assessments yet.</p>
        ) : (
          <ul className="feature-list">
            {assessments.map((assessment) => (
              <li key={assessment.id} className="feature-item">
                <button
                  className="button ghost"
                  type="button"
                  aria-pressed={selected?.id === assessment.id}
                  onClick={() => void loadDetail(assessment.id)}
                >
                  {assessment.reference}
                </button>
                <strong>{assessment.title}</strong>
                <span className="badge">
                  {assessment.status ??
                    analysisPhaseLabel(assessment.analysisStatus)}
                </span>
                <span className="feature-props">
                  {assessment.analysisStatus === "completed" &&
                  assessment.areaM2 !== null
                    ? `${assessment.areaM2.toLocaleString("en-GB")} m² (${assessment.areaHa?.toLocaleString("en-GB")} ha) · ${assessment.layerIntersectionCount} layer overlap(s) · ${assessment.riskIntersectionCount} risk overlap(s) · `
                    : `${analysisPhaseLabel(assessment.analysisStatus)} · `}
                  {assessment.createdAt.slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selected ? (
        <section className="card" aria-labelledby="assessment-detail-heading">
          <div className="card-header">
            <div>
              <p className="eyebrow">{selected.reference}</p>
              <h2 id="assessment-detail-heading">{selected.title}</h2>
            </div>
            <span className="badge">
              {selected.status ?? analysisPhaseLabel(selected.analysisStatus)}
            </span>
          </div>

          {detailAnalysis === null ? (
            <div className="stack" role="status" aria-live="polite">
              <p>
                {selected.analysisStatus === "queued"
                  ? "Queued for analysis. The worker will process this assessment shortly."
                  : selected.analysisStatus === "processing"
                    ? "Analysis in progress. Results appear automatically when it finishes."
                    : "The analysis failed."}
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
                    Retry analysis
                  </button>
                </div>
              ) : null}
              <p className="muted">Version {selected.version}</p>
            </div>
          ) : (
            <>
          <dl className="resource-list">
            <div className="resource-item">
              <dt>Area</dt>
              <dd>
                {selected.areaM2?.toLocaleString("en-GB") ?? "–"} m² ·{" "}
                {selected.areaHa?.toLocaleString("en-GB") ?? "–"} ha
              </dd>
            </div>
            {detailCentroid ? (
              <>
                <div className="resource-item">
                  <dt>Centroid (EPSG:3763)</dt>
                  <dd>
                    E {detailCentroid.easting.toLocaleString("en-GB")} · N{" "}
                    {detailCentroid.northing.toLocaleString("en-GB")}
                  </dd>
                </div>
                <div className="resource-item">
                  <dt>WGS84 centroid</dt>
                  <dd>
                    {detailCentroid.lat.toFixed(5)},{" "}
                    {detailCentroid.lon.toFixed(5)}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>

          {selected.notes ? (
            <p className="muted">Notes: {selected.notes}</p>
          ) : null}

          <section aria-labelledby="layer-overlaps-heading">
            <h3 id="layer-overlaps-heading">Layer overlaps</h3>
            {detailAnalysis.limits?.layerTruncated ? (
              <p className="alert">
                Only the first {detailAnalysis.limits.layerLimit} overlapping
                features are listed; this result is truncated.
              </p>
            ) : null}
            {detailAnalysis.layerIntersections.length === 0 ? (
              <p className="muted">
                The polygon does not overlap any polygon layer features.
              </p>
            ) : (
              <div
                className="table-scroll"
                role="region"
                aria-label="Layer overlaps table"
                tabIndex={0}
              >
                <table className="data-table">
                  <caption className="sr-only">
                    Overlapping layer features with area and share of the
                    assessment polygon
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Layer</th>
                      <th scope="col">Feature</th>
                      <th scope="col">Area (m²)</th>
                      <th scope="col">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailAnalysis.layerIntersections.map((hit) => (
                      <tr key={`${hit.layerId}:${hit.featureId}`}>
                        <td>
                          {hit.layerName}{" "}
                          <span className="muted">({hit.layerCategory})</span>
                        </td>
                        <td>{hit.label ?? hit.featureId.slice(0, 8)}</td>
                        <td>{hit.areaM2.toLocaleString("en-GB")}</td>
                        <td>{hit.percent.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="risk-overlaps-heading">
            <h3 id="risk-overlaps-heading">Risk overlaps</h3>
            {detailAnalysis.limits?.riskTruncated ? (
              <p className="alert">
                Only the first {detailAnalysis.limits.riskLimit} overlapping
                risks are listed; this result is truncated.
              </p>
            ) : null}
            {detailAnalysis.riskIntersections.length === 0 ? (
              <p className="muted">
                The polygon does not overlap any active risks.
              </p>
            ) : (
              <div
                className="table-scroll"
                role="region"
                aria-label="Risk overlaps table"
                tabIndex={0}
              >
                <table className="data-table">
                  <caption className="sr-only">
                    Overlapping risks with level, area and share of the
                    assessment polygon
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Risk</th>
                      <th scope="col">Category</th>
                      <th scope="col">Level</th>
                      <th scope="col">Area (m²)</th>
                      <th scope="col">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailAnalysis.riskIntersections.map((hit) => (
                      <tr key={hit.riskId}>
                        <td>{hit.name}</td>
                        <td>{hit.category}</td>
                        <td>
                          <span
                            className={`severity severity-${hit.riskLevel === "critical" ? "critical" : hit.riskLevel === "high" ? "high" : hit.riskLevel === "medium" ? "medium" : "low"}`}
                          >
                            {hit.riskLevel}
                          </span>
                        </td>
                        <td>{hit.areaM2.toLocaleString("en-GB")}</td>
                        <td>{hit.percent.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
                    Mark reviewed
                  </button>
                ) : null}
                {selected.status !== null && selected.status !== "archived" ? (
                  <button
                    className="button ghost"
                    type="button"
                    disabled={pending}
                    onClick={() => void updateAssessment({ status: "archived" })}
                  >
                    Archive
                  </button>
                ) : null}
              </div>
              <label className="field">
                <span>Review notes</span>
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
                  Save notes
                </button>
                <span className="muted">Version {selected.version}</span>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
