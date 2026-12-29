"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, type FormEvent } from "react";
import type {
  Incident,
  IncidentSeverity,
  IncidentType,
  ListIncidentsResponse,
  LocaleCode,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import type { BasemapConfig } from "@/lib/env.ts";
import { formatDateTime } from "@/lib/format";
import { useRealtime } from "@/lib/use-realtime";
import { IncidentTrackingMeta } from "./incident-tracking-meta";
import { PointPicker, type MapPoint } from "./point-picker";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { CivicPagination } from "./civic/civic-pagination";

const TYPES: IncidentType[] = [
  "fire",
  "flood",
  "road_accident",
  "road_closure",
  "medical",
  "hazmat",
  "other",
];
const SEVERITIES: IncidentSeverity[] = ["low", "medium", "high", "critical"];

export interface OperationalFeedProps {
  initialIncidents: Incident[];
  realtimePort: string | null;
  canWrite: boolean;
  basemap: BasemapConfig | null;
}

export function OperationalFeed({
  initialIncidents,
  realtimePort,
  canWrite,
  basemap,
}: OperationalFeedProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [incidents, setIncidents] = useState<Incident[]>(initialIncidents);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [point, setPoint] = useState<MapPoint | null>(null);
  const [shown, setShown] = useState(8);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/incidents", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListIncidentsResponse;
    setIncidents(body.items);
  }, []);

  const connection = useRealtime({
    port: realtimePort,
    topic: "operational-feed",
    onEvent: () => void refresh(),
  });

  async function createIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/incidents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          type: data.get("type"),
          severity: data.get("severity"),
          location: data.get("location") || undefined,
          ...(point ? { geometry: point } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("incidents.createFailed"));
        return;
      }
      form.reset();
      setPoint(null);
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="feed-status">
        <span
          className={`dot ${connection === "live" ? "dot-live" : connection === "connecting" ? "dot-pending" : "dot-offline"}`}
          aria-hidden="true"
        />
        <span className="muted">
          {connection === "live"
            ? t("realtime.connected")
            : connection === "connecting"
              ? t("realtime.connectingUpdates")
              : t("realtime.offlineUpdates")}
        </span>
      </div>

      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("incidents.report")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form stack" onSubmit={createIncident}>
            <PointPicker
              basemap={basemap}
              value={point}
              onChange={setPoint}
              ariaLabel={t("incidents.pointMapLabel")}
              className="incident-point-picker"
            />
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.incidentTitle")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
              <label className="field">
                <span>{t("fields.type")}</span>
                <select name="type" defaultValue="fire">
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {domainLabel(t, "incidentType", type)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("fields.severity")}</span>
                <select name="severity" defaultValue="medium">
                  {SEVERITIES.map((severity) => (
                    <option key={severity} value={severity}>
                      {domainLabel(t, "incidentSeverity", severity)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("fields.location")}</span>
                <input name="location" maxLength={200} />
              </label>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("incidents.reporting") : t("incidents.report")}
              </button>
            </div>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {incidents.length === 0 ? (
        <p className="muted">{t("incidents.empty")}</p>
      ) : (
        <>
          <ul className="incident-list">
            {incidents.slice(0, shown).map((incident) => (
              <li key={incident.id} className="incident">
                <div className="incident-main">
                  <span className={`severity severity-${incident.severity}`}>
                    {domainLabel(t, "incidentSeverity", incident.severity)}
                  </span>
                  <Link href={`/incidents/${incident.id}`}>
                    <strong>{incident.title}</strong>
                  </Link>
                  <span className="muted">
                    {domainLabel(t, "incidentType", incident.type)}
                    {incident.reportCategory
                      ? ` · ${domainLabel(t, "reportCategory", incident.reportCategory)}`
                      : ""}
                    {incident.location ? ` · ${incident.location}` : ""}
                  </span>
                </div>
                <div className="incident-meta">
                  {incident.source === "public_report" ? (
                    <span className="badge">
                      {domainLabel(t, "incidentSource", incident.source)}
                    </span>
                  ) : null}
                  <IncidentTrackingMeta
                    incident={incident}
                    locale={locale}
                    t={t}
                  />
                  <span className={`badge status-${incident.status}`}>
                    {domainLabel(t, "incidentStatus", incident.status)}
                  </span>
                  <span className="muted">
                    {t("common.utcDateTime", {
                      date: formatDateTime(
                        locale,
                        new Date(incident.createdAt),
                        "UTC",
                      ),
                    })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <CivicPagination
            shown={shown}
            total={incidents.length}
            step={8}
            moreLabel={t("actions.loadMore")}
            onShowMore={() => setShown((prev) => prev + 8)}
            onShowLess={() => setShown(8)}
          />
        </>
      )}
    </div>
  );
}
