"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  INCIDENT_TYPES,
  type Incident,
  type ListIncidentsResponse,
  type LocaleCode,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { useRealtime } from "@/lib/use-realtime";

type View = "list" | "kanban" | "table";

export function IncidentExplorer({
  initialIncidents,
  realtimePort,
}: {
  initialIncidents: Incident[];
  realtimePort: string | null;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [incidents, setIncidents] = useState(initialIncidents);
  const [view, setView] = useState<View>("list");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [severity, setSeverity] = useState("");
  const [q, setQ] = useState("");
  const [degraded, setDegraded] = useState(false);

  const refresh = useCallback(async () => {
    const params = new URLSearchParams({ limit: "100" });
    if (status) params.set("status", status);
    if (type) params.set("type", type);
    if (severity) params.set("severity", severity);
    if (q.trim()) params.set("q", q.trim());
    try {
      const response = await fetch(`/api/incidents?${params}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        setDegraded(true);
        return;
      }
      const body = (await response.json()) as ListIncidentsResponse;
      setDegraded(false);
      setIncidents(body.items);
    } catch {
      setDegraded(true);
    }
  }, [status, type, severity, q]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useRealtime({
    port: realtimePort,
    topic: "operational-feed",
    onEvent: () => void refresh(),
  });

  function onFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void refresh();
  }

  const row = (incident: Incident) => (
    <li key={incident.id}>
      <Link href={`/incidents/${incident.id}`}>{incident.title}</Link>{" "}
      <span className="muted">
        {domainLabel(t, "incidentStatus", incident.status)} ·{" "}
        {domainLabel(t, "incidentType", incident.type)} ·{" "}
        {domainLabel(t, "incidentSeverity", incident.severity)} ·{" "}
        {formatDateTime(locale, new Date(incident.createdAt))}
      </span>
    </li>
  );

  return (
    <div className="stack">
      <form onSubmit={onFilter} className="inline-form">
        <label>
          {t("protection.explorerSearch")}
          <input value={q} onChange={(e) => setQ(e.target.value)} type="search" />
        </label>
        <label>
          {t("protection.filterStatus")}
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">—</option>
            {INCIDENT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {domainLabel(t, "incidentStatus", value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("protection.filterType")}
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">—</option>
            {INCIDENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {domainLabel(t, "incidentType", value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("protection.filterSeverity")}
          <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">—</option>
            {INCIDENT_SEVERITIES.map((value) => (
              <option key={value} value={value}>
                {domainLabel(t, "incidentSeverity", value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("protection.explorerView")}
          <select value={view} onChange={(e) => setView(e.target.value as View)}>
            <option value="list">{t("protection.viewList")}</option>
            <option value="kanban">{t("protection.viewKanban")}</option>
            <option value="table">{t("protection.viewTable")}</option>
          </select>
        </label>
        <button className="button" type="submit">
          {t("protection.filterApply")}
        </button>
      </form>
      {degraded ? (
        <p className="degraded-note" role="alert">
          {t("errors.serviceUnavailable")}
        </p>
      ) : null}
      {view === "list" ? (
        <ul className="record-list">{incidents.map(row)}</ul>
      ) : view === "kanban" ? (
        <div className="kanban">
          {INCIDENT_STATUSES.map((columnStatus) => (
            <section key={columnStatus}>
              <h3>{domainLabel(t, "incidentStatus", columnStatus)}</h3>
              <ul className="record-list">
                {incidents
                  .filter((incident) => incident.status === columnStatus)
                  .map(row)}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>{t("fields.title")}</th>
              <th>{t("protection.filterStatus")}</th>
              <th>{t("protection.filterType")}</th>
              <th>{t("protection.filterSeverity")}</th>
              <th>{t("fields.startsAt")}</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((incident) => (
              <tr key={incident.id}>
                <td>
                  <Link href={`/incidents/${incident.id}`}>{incident.title}</Link>
                </td>
                <td>{domainLabel(t, "incidentStatus", incident.status)}</td>
                <td>{domainLabel(t, "incidentType", incident.type)}</td>
                <td>{domainLabel(t, "incidentSeverity", incident.severity)}</td>
                <td>{formatDateTime(locale, new Date(incident.createdAt))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
