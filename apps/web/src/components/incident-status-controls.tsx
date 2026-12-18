"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Incident } from "@civitas/contracts";

const STATUSES: Incident["status"][] = ["reported", "active", "resolved"];

export interface IncidentStatusControlsProps {
  incident: Incident;
}

export function IncidentStatusControls({
  incident,
}: IncidentStatusControlsProps) {
  const router = useRouter();
  const [status, setStatus] = useState<Incident["status"]>(incident.status);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/incidents/${incident.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status,
          expectedVersion: incident.version,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Could not update the status");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="row-form">
        <label className="field">
          <span>Status</span>
          <select
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as Incident["status"])
            }
          >
            {STATUSES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button"
          type="button"
          disabled={pending || status === incident.status}
          onClick={() => void save()}
        >
          {pending ? "Updating…" : "Update status"}
        </button>
      </div>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
