"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  Incident,
  IncidentSeverity,
  IncidentType,
  ListIncidentsResponse,
} from "@civitas/contracts";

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
  const [connection, setConnection] = useState<"connecting" | "live" | "offline">(
    "connecting",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const attempts = useRef(0);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/incidents", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListIncidentsResponse;
    setIncidents(body.items);
  }, []);

  useEffect(() => {
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const url = realtimePort
        ? `${protocol}://${window.location.hostname}:${realtimePort}/realtime`
        : `${protocol}://${window.location.host}/realtime`;
      socket = new WebSocket(url);
      setConnection("connecting");

      socket.onopen = () => {
        attempts.current = 0;
        setConnection("live");
        socket?.send(
          JSON.stringify({ type: "subscribe", topic: "operational-feed" }),
        );
        // Reconcile anything missed while disconnected.
        void refresh();
      };

      socket.onmessage = (raw) => {
        try {
          const message = JSON.parse(String(raw.data)) as { type?: string };
          if (message.type === "event") void refresh();
          if (message.type === "session-expired") socket?.close();
        } catch {
          // Ignore malformed frames; the server is authoritative.
        }
      };

      socket.onclose = (event) => {
        setConnection("offline");
        socket = null;
        if (disposed) return;
        if (event.code === 4401) {
          void fetch("/api/auth/refresh", { method: "POST" }).then(
            (response) => {
              if (response.ok) connect();
            },
          );
          return;
        }
        const delay = Math.min(30_000, 500 * 2 ** attempts.current);
        attempts.current += 1;
        retryTimer = setTimeout(connect, delay);
      };

      socket.onerror = () => socket?.close();
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      socket?.close();
    };
  }, [realtimePort, refresh]);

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
                <strong>{incident.title}</strong>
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
