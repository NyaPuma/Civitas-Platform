"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Incident } from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";

const STATUSES: Incident["status"][] = ["reported", "active", "resolved"];

export interface IncidentStatusControlsProps {
  incident: Incident;
}

export function IncidentStatusControls({
  incident,
}: IncidentStatusControlsProps) {
  const router = useRouter();
  const t = useTranslations();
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
        setError(body?.error?.message ?? t("incidents.statusUpdateFailed"));
        return;
      }
      router.refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="row-form">
        <label className="field">
          <span>{t("fields.status")}</span>
          <select
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as Incident["status"])
            }
          >
            {STATUSES.map((option) => (
              <option key={option} value={option}>
                {domainLabel(t, "incidentStatus", option)}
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
          {pending ? t("actions.updating") : t("incidents.updateStatus")}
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
