"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type {
  IncidentResourceAssignment,
  Resource,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";

export interface IncidentAssignmentsProps {
  incidentId: string;
  incidentVersion: number;
  assignments: IncidentResourceAssignment[];
  resources: Resource[];
  canWrite: boolean;
}

export function IncidentAssignments({
  incidentId,
  incidentVersion,
  assignments,
  resources,
  canWrite,
}: IncidentAssignmentsProps) {
  const router = useRouter();
  const t = useTranslations();
  const [resourceId, setResourceId] = useState(resources[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function assign() {
    if (!resourceId) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/incidents/${incidentId}/assignments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resourceId,
          expectedIncidentVersion: incidentVersion,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("incidents.assignFailed"));
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function remove(assignment: IncidentResourceAssignment) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/incidents/${incidentId}/assignments/${assignment.resourceId}?expectedIncidentVersion=${incidentVersion}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("incidents.unassignFailed"));
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <h3>{t("incidents.assignedResources")}</h3>
      {assignments.length === 0 ? (
        <p className="muted">{t("incidents.noAssignments")}</p>
      ) : (
        <ul className="resource-list">
          {assignments.map((assignment) => (
            <li key={assignment.id} className="resource-item">
              <div className="resource-main">
                <span className="badge">
                  {domainLabel(t, "resourceKind", assignment.resourceKind)}
                </span>
                <strong>{assignment.resourceName}</strong>
                <span className="muted">
                  {domainLabel(t, "resourceStatus", assignment.resourceStatus)}
                </span>
              </div>
              {canWrite ? (
                <button
                  className="button ghost"
                  type="button"
                  disabled={pending}
                  onClick={() => void remove(assignment)}
                >
                  {t("actions.remove")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <div className="row-form">
          <label className="field grow">
            <span>{t("incidents.assignResource")}</span>
            <select
              value={resourceId}
              onChange={(event) => setResourceId(event.target.value)}
            >
              {resources.map((resource) => (
                <option key={resource.id} value={resource.id}>
                  {resource.name} ({domainLabel(t, "resourceKind", resource.kind)} ·{" "}
                  {domainLabel(t, "resourceStatus", resource.status)})
                </option>
              ))}
            </select>
          </label>
          <button
            className="button"
            type="button"
            disabled={pending || !resourceId}
            onClick={() => void assign()}
          >
            {pending ? t("actions.working") : t("actions.assign")}
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
