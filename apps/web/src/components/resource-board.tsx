"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  ListResourcesResponse,
  LocaleCode,
  Resource,
} from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { useRealtime } from "@/lib/use-realtime";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { CivicPagination } from "./civic/civic-pagination";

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
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [resources, setResources] = useState<Resource[]>(initialResources);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [shown, setShown] = useState(10);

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
        setError(body?.error?.message ?? t("resources.createFailed"));
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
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
        setError(t("resources.statusUpdateFailed"));
        return;
      }
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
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
            ? t("realtime.liveAvailability")
            : connection === "connecting"
              ? t("realtime.connectingUpdates")
              : t("realtime.offlineUpdates")}
        </span>
      </div>

      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("resources.add")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form row-form" onSubmit={createResource}>
            <label className="field grow">
              <span>{t("resources.nameLabel")}</span>
              <input name="name" required minLength={2} maxLength={120} />
            </label>
            <label className="field">
              <span>{t("fields.kind")}</span>
              <select name="kind" defaultValue="vehicle">
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {domainLabel(t, "resourceKind", kind)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("fields.category")}</span>
              <input name="category" required maxLength={60} defaultValue="general" />
            </label>
            <label className="field">
              <span>{t("fields.quantity")}</span>
              <input name="quantity" type="number" min={1} max={10000} defaultValue={1} />
            </label>
            <button className="button" type="submit" disabled={pending}>
              {pending ? t("actions.adding") : t("resources.add")}
            </button>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      <div className="civic-filter-bar" role="group" aria-label={t("fields.status")}>
        <button
          type="button"
          className="civic-filter-chip"
          aria-pressed={statusFilter === "all"}
          onClick={() => {
            setStatusFilter("all");
            setShown(10);
          }}
        >
          {resources.length}
        </button>
        {STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            className="civic-filter-chip"
            aria-pressed={statusFilter === status}
            onClick={() => {
              setStatusFilter(status);
              setShown(10);
            }}
          >
            {domainLabel(t, "resourceStatus", status)} (
            {resources.filter((r) => r.status === status).length})
          </button>
        ))}
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {(() => {
        const filtered =
          statusFilter === "all"
            ? resources
            : resources.filter((r) => r.status === statusFilter);
        if (filtered.length === 0) {
          return <p className="muted">{t("resources.emptyBoard")}</p>;
        }
        return (
          <>
            <ul className="resource-list">
              {filtered.slice(0, shown).map((resource) => (
                <li key={resource.id} className="resource-item">
                  <div className="resource-main">
                    <span className={`badge status-${resource.status}`}>
                      {domainLabel(t, "resourceStatus", resource.status)}
                    </span>
                    <strong>{resource.name}</strong>
                    <span className="muted">
                      {t("resources.meta", {
                        kind: domainLabel(t, "resourceKind", resource.kind),
                        category: resource.category,
                        quantity: formatNumber(locale, resource.quantity),
                      })}
                    </span>
                  </div>
                  <label className="field inline-field">
                    <span className="sr-only">
                      {t("resources.statusFor", { name: resource.name })}
                    </span>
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
                          {domainLabel(t, "resourceStatus", status)}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
            <CivicPagination
              shown={shown}
              total={filtered.length}
              step={10}
              moreLabel={t("actions.loadMore")}
              onShowMore={() => setShown((prev) => prev + 10)}
              onShowLess={() => setShown(10)}
            />
          </>
        );
      })()}
    </div>
  );
}
