"use client";

import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import type {
  Incident,
  IncidentSeverity,
  IncidentType,
  ListIncidentsResponse,
} from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";

const TYPES: IncidentType[] = [
  "fire",
  "flood",
  "road_accident",
  "medical",
  "hazmat",
  "other",
];
const SEVERITIES: IncidentSeverity[] = ["low", "medium", "high", "critical"];

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});

function formatDate(value: string): string {
  return `${dateFormat.format(new Date(value))} UTC`;
}

export interface OperationalFeedProps {
  initialIncidents: Incident[];
  realtimePort: string | null;
  canWrite: boolean;
}

export function OperationalFeed({
  initialIncidents,
  realtimePort,
  canWrite,
}: OperationalFeedProps) {
  const [incidents, setIncidents] = useState<Incident[]>(initialIncidents);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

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
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Could not create the incident");
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError("Network error. Try again.");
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
            ? "Live updates connected"
            : connection === "connecting"
              ? "Connecting to live updates…"
              : "Live updates offline - reconnecting"}
        </span>
      </div>

      {canWrite ? (
        <form className="form row-form" onSubmit={createIncident}>
          <label className="field grow">
            <span>Incident title</span>
            <input name="title" required minLength={3} maxLength={200} />
          </label>
          <label className="field">
            <span>Type</span>
            <select name="type" defaultValue="fire">
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {type.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Severity</span>
            <select name="severity" defaultValue="medium">
              {SEVERITIES.map((severity) => (
                <option key={severity} value={severity}>
                  {severity}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Location</span>
            <input name="location" maxLength={200} />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? "Reporting…" : "Report incident"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {incidents.length === 0 ? (
        <p className="muted">No incidents recorded for this municipality.</p>
      ) : (
        <ul className="incident-list">
          {incidents.map((incident) => (
            <li key={incident.id} className="incident">
              <div className="incident-main">
                <span className={`severity severity-${incident.severity}`}>
                  {incident.severity}
                </span>
                <Link href={`/incidents/${incident.id}`}>
                  <strong>{incident.title}</strong>
                </Link>
                <span className="muted">
                  {incident.type.replace("_", " ")}
                  {incident.location ? ` · ${incident.location}` : ""}
                </span>
              </div>
              <div className="incident-meta">
                <span className={`badge status-${incident.status}`}>
                  {incident.status}
                </span>
                <span className="muted">{formatDate(incident.createdAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
