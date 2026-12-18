"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { ListResourcesResponse, Resource } from "@civitas/contracts";
import { useRealtime } from "@/lib/use-realtime";

const STATUSES: Resource["status"][] = [
  "available",
  "assigned",
  "out_of_service",
];

const KINDS: Resource["kind"][] = ["vehicle", "team", "equipment", "facility"];

export interface ResourceBoardProps {
  initialResources: Resource[];
  realtimePort: string | null;
  canWrite: boolean;
}

export function ResourceBoard({
  initialResources,
  realtimePort,
  canWrite,
}: ResourceBoardProps) {
  const [resources, setResources] = useState<Resource[]>(initialResources);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/resources", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListResourcesResponse;
    setResources(body.items);
  }, []);

  const connection = useRealtime({
    port: realtimePort,
    topic: "resources",
    onEvent: () => void refresh(),
  });

  async function createResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/resources", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          kind: data.get("kind"),
          category: data.get("category"),
          quantity: Number(data.get("quantity") ?? 1),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? "Could not create the resource");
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

  async function changeStatus(resource: Resource, status: Resource["status"]) {
    setError(null);
    try {
      const response = await fetch(`/api/resources/${resource.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status, expectedVersion: resource.version }),
      });
      if (!response.ok) {
        setError("Could not update the resource status. Refresh and retry.");
        return;
      }
      await refresh();
    } catch {
      setError("Network error. Try again.");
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
            ? "Live availability updates"
            : connection === "connecting"
              ? "Connecting to live updates…"
              : "Live updates offline - reconnecting"}
        </span>
      </div>

      {canWrite ? (
        <form className="form row-form" onSubmit={createResource}>
          <label className="field grow">
            <span>Resource name</span>
            <input name="name" required minLength={2} maxLength={120} />
          </label>
          <label className="field">
            <span>Kind</span>
            <select name="kind" defaultValue="vehicle">
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Category</span>
            <input name="category" required maxLength={60} defaultValue="general" />
          </label>
          <label className="field">
            <span>Quantity</span>
            <input name="quantity" type="number" min={1} max={10000} defaultValue={1} />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add resource"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {resources.length === 0 ? (
        <p className="muted">No resources registered for this municipality.</p>
      ) : (
        <ul className="resource-list">
          {resources.map((resource) => (
            <li key={resource.id} className="resource-item">
              <div className="resource-main">
                <span className={`badge status-${resource.status}`}>
                  {resource.status.replace("_", " ")}
                </span>
                <strong>{resource.name}</strong>
                <span className="muted">
                  {resource.kind} · {resource.category} · qty {resource.quantity}
                </span>
              </div>
              <label className="field inline-field">
                <span className="sr-only">Status for {resource.name}</span>
                <select
                  value={resource.status}
                  disabled={!canWrite}
                  onChange={(event) =>
                    void changeStatus(
                      resource,
                      event.target.value as Resource["status"],
                    )
                  }
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
