"use client";

import { useCallback, useState, type FormEvent } from "react";
import type {
  ListSupportPointsResponse,
  SupportPoint,
} from "@civitas/contracts";

const KINDS: SupportPoint["kind"][] = [
  "shelter",
  "meeting_point",
  "health_facility",
  "fire_station",
  "police_station",
  "other",
];

export interface SupportPointBoardProps {
  initialPoints: SupportPoint[];
  canWrite: boolean;
}

export function SupportPointBoard({
  initialPoints,
  canWrite,
}: SupportPointBoardProps) {
  const [points, setPoints] = useState<SupportPoint[]>(initialPoints);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/support-points", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListSupportPointsResponse;
    setPoints(body.items);
  }, []);

  async function createPoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/support-points", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          kind: data.get("kind"),
          address: data.get("address") || undefined,
          contact: data.get("contact") || undefined,
          capacity: data.get("capacity")
            ? Number(data.get("capacity"))
            : undefined,
          lon: Number(data.get("lon")),
          lat: Number(data.get("lat")),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Could not create the support point");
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

  async function toggleActive(point: SupportPoint) {
    setError(null);
    const response = await fetch(`/api/support-points/${point.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        active: !point.active,
        expectedVersion: point.version,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? "Could not update the support point");
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <form className="form" onSubmit={createPoint}>
          <div className="row-form">
            <label className="field grow">
              <span>Name</span>
              <input name="name" required minLength={2} maxLength={160} />
            </label>
            <label className="field">
              <span>Kind</span>
              <select name="kind" defaultValue="shelter">
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind.replace("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Capacity</span>
              <input name="capacity" type="number" min={0} max={1000000} />
            </label>
          </div>
          <div className="row-form">
            <label className="field grow">
              <span>Address</span>
              <input name="address" maxLength={300} />
            </label>
            <label className="field">
              <span>Contact</span>
              <input name="contact" maxLength={120} />
            </label>
            <label className="field">
              <span>Longitude</span>
              <input name="lon" type="number" step="any" min={-180} max={180} required />
            </label>
            <label className="field">
              <span>Latitude</span>
              <input name="lat" type="number" step="any" min={-90} max={90} required />
            </label>
            <button className="button" type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add support point"}
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {points.length === 0 ? (
        <p className="muted">No support points registered for this municipality.</p>
      ) : (
        <ul className="resource-list">
          {points.map((point) => (
            <li key={point.id} className="resource-item">
              <div className="resource-main">
                <span className={`badge ${point.active ? "status-available" : "status-out_of_service"}`}>
                  {point.active ? "active" : "inactive"}
                </span>
                <strong>{point.name}</strong>
                <span className="muted">
                  {point.kind.replace("_", " ")}
                  {point.address ? ` · ${point.address}` : ""}
                  {point.capacity !== null ? ` · capacity ${point.capacity}` : ""}
                  {point.contact ? ` · ${point.contact}` : ""}
                </span>
              </div>
              <div className="resource-main">
                <span className="muted">
                  {point.lat.toFixed(4)}, {point.lon.toFixed(4)}
                </span>
                {canWrite ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void toggleActive(point)}
                  >
                    {point.active ? "Deactivate" : "Activate"}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
