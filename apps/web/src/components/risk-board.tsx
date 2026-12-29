"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type {
  ListRisksResponse,
  Pagination,
  Risk,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";

const CATEGORIES: Risk["category"][] = [
  "flood",
  "wildfire",
  "earthquake",
  "landslide",
  "industrial",
  "coastal",
  "other",
];

const FACTORS = [1, 2, 3, 4, 5];

export interface RiskBoardProps {
  initialRisks: Risk[];
  initialPagination?: Pagination;
  canWrite: boolean;
}

export function RiskBoard({
  initialRisks,
  initialPagination,
  canWrite,
}: RiskBoardProps) {
  const t = useTranslations();
  const [risks, setRisks] = useState<Risk[]>(initialRisks);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/risks", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListRisksResponse;
    setRisks(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/risks?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListRisksResponse;
      setRisks((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createRisk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/risks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"),
          category: data.get("category"),
          mitigation: data.get("mitigation") || undefined,
          probability: Number(data.get("probability")),
          severity: Number(data.get("severity")),
          exposure: Number(data.get("exposure")),
          geometry: {
            type: "Point",
            coordinates: [Number(data.get("lon")), Number(data.get("lat"))],
          },
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("risks.createFailed"));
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

  async function transition(risk: Risk, status: "published" | "archived") {
    setError(null);
    const response = await fetch(`/api/risks/${risk.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, expectedVersion: risk.version }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? t("risks.updateFailed"));
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("risks.create")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createRisk}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("risks.nameLabel")}</span>
                <input name="name" required minLength={3} maxLength={160} />
              </label>
              <label className="field">
                <span>{t("fields.category")}</span>
                <select name="category" defaultValue="flood">
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {domainLabel(t, "riskCategory", category)}
                    </option>
                  ))}
                </select>
              </label>
              {(["probability", "severity", "exposure"] as const).map((factor) => (
                <label key={factor} className="field">
                  <span>{t(`risks.factors.${factor}`)}</span>
                  <select name={factor} defaultValue="3">
                    {FACTORS.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="field">
                <span>{t("fields.longitude")}</span>
                <input name="lon" type="number" step="any" required defaultValue={-8.6} />
              </label>
              <label className="field">
                <span>{t("fields.latitude")}</span>
                <input name="lat" type="number" step="any" required defaultValue={41.2} />
              </label>
            </div>
            <label className="field">
              <span>{t("fields.mitigation")}</span>
              <input name="mitigation" maxLength={5000} />
            </label>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.saving") : t("risks.create")}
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

      {risks.length === 0 ? (
        <p className="muted">{t("risks.emptyBoard")}</p>
      ) : (
        <ul className="notice-list">
          {risks.map((risk) => (
            <li key={risk.id} className="notice">
              <div className="incident-main">
                <span className={`severity severity-${risk.riskLevel === "critical" ? "danger" : risk.riskLevel === "high" ? "warning" : "info"}`}>
                  {domainLabel(t, "riskLevel", risk.riskLevel)}
                </span>
                <strong>{risk.name}</strong>
                <span className="badge">
                  {domainLabel(t, "riskCategory", risk.category)}
                </span>
                <span className="badge">
                  {domainLabel(t, "riskStatus", risk.status)}
                </span>
                <span className="muted">
                  {domainLabel(t, "geometryType", risk.geometryType)}
                </span>
              </div>
              {risk.mitigation ? <p>{risk.mitigation}</p> : null}
              {canWrite ? (
                <div className="incident-meta">
                  {risk.status !== "published" ? (
                    <button className="button" type="button" onClick={() => void transition(risk, "published")}>
                      {t("actions.publish")}
                    </button>
                  ) : null}
                  {risk.status !== "archived" ? (
                    <button className="button ghost" type="button" onClick={() => void transition(risk, "archived")}>
                      {t("actions.archive")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {pagination?.hasMore ? (
        <div className="masthead-actions">
          <button
            className="button ghost"
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? t("actions.loading") : t("actions.loadMore")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
