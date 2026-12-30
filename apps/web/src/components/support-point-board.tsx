"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  ListSupportPointsResponse,
  LocaleCode,
  Pagination,
  SupportPoint,
} from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { supportPointKindKey } from "@/lib/support-points-map";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";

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
  initialPagination?: Pagination;
  canWrite: boolean;
}

export function SupportPointBoard({
  initialPoints,
  initialPagination,
  canWrite,
}: SupportPointBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [points, setPoints] = useState<SupportPoint[]>(initialPoints);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/support-points", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListSupportPointsResponse;
    setPoints(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/support-points?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListSupportPointsResponse;
      setPoints((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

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
        setError(body?.error?.message ?? t("supportPoints.createFailed"));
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

  async function updateOccupancy(
    event: React.FormEvent<HTMLFormElement>,
    point: SupportPoint,
  ) {
    event.preventDefault();
    setError(null);
    const data = new FormData(event.currentTarget);
    const response = await fetch(`/api/support-points/${point.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        occupiedCount: Number(data.get("occupiedCount") ?? point.occupiedCount),
        allowsAnimals: data.get("allowsAnimals") === "on",
        suppliesNote: String(data.get("suppliesNote") ?? "") || null,
        fillLevelPercent:
          String(data.get("fillLevelPercent") ?? "") === ""
            ? null
            : Number(data.get("fillLevelPercent")),
        expectedVersion: point.version,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? t("supportPoints.updateFailed"));
      return;
    }
    await refresh();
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
      setError(body?.error?.message ?? t("supportPoints.updateFailed"));
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("supportPoints.add")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createPoint}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.name")}</span>
                <input name="name" required minLength={2} maxLength={160} />
              </label>
              <label className="field">
                <span>{t("fields.kind")}</span>
                <select name="kind" defaultValue="shelter">
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(supportPointKindKey(kind))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("fields.capacity")}</span>
                <input name="capacity" type="number" min={0} max={1000000} />
              </label>
            </div>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.address")}</span>
                <input name="address" maxLength={300} />
              </label>
              <label className="field">
                <span>{t("fields.contact")}</span>
                <input name="contact" maxLength={120} />
              </label>
              <label className="field">
                <span>{t("fields.longitude")}</span>
                <input name="lon" type="number" step="any" min={-180} max={180} required />
              </label>
              <label className="field">
                <span>{t("fields.latitude")}</span>
                <input name="lat" type="number" step="any" min={-90} max={90} required />
              </label>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.adding") : t("supportPoints.add")}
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

      {points.length === 0 ? (
        <p className="muted">{t("supportPoints.emptyBoard")}</p>
      ) : (
        <ul className="resource-list">
          {points.map((point) => (
            <li key={point.id} className="resource-item">
              <div className="resource-main">
                <span className={`badge ${point.active ? "status-available" : "status-out_of_service"}`}>
                  {point.active
                    ? t("supportPoints.active")
                    : t("supportPoints.inactive")}
                </span>
                <strong>{point.name}</strong>
                <span className="muted">
                  {t("supportPoints.boardMeta", {
                    kind: domainLabel(t, "supportPointKind", point.kind),
                    address: point.address ?? "none",
                    capacity:
                      point.capacity !== null
                        ? formatNumber(locale, point.capacity)
                        : "none",
                    contact: point.contact ?? "none",
                  })}
                </span>
              </div>
              <div className="resource-main">
                <span className="muted">
                  <bdi dir="ltr">{point.lat.toFixed(4)}, {point.lon.toFixed(4)}</bdi>
                </span>
                {canWrite ? (
                  <form onSubmit={(event) => void updateOccupancy(event, point)} className="inline-form">
                    <label>
                      {t("supportPoints.occupied")}
                      <input name="occupiedCount" type="number" min={0} defaultValue={point.occupiedCount} />
                    </label>
                    <label>
                      <input name="allowsAnimals" type="checkbox" defaultChecked={point.allowsAnimals} />
                      {t("supportPoints.animalsAllowed")}
                    </label>
                    <label>
                      {t("supportPoints.supplies")}
                      <input name="suppliesNote" defaultValue={point.suppliesNote ?? ""} />
                    </label>
                    <label>
                      {t("supportPoints.fill")}
                      <input name="fillLevelPercent" type="number" min={0} max={100} defaultValue={point.fillLevelPercent ?? ""} />
                    </label>
                    <button type="submit" className="button-secondary">
                      {t("actions.save")}
                    </button>
                  </form>
                ) : null}
                {canWrite ? (
                  <button
                    className="button ghost"
                    type="button"
                    onClick={() => void toggleActive(point)}
                  >
                    {point.active
                      ? t("actions.deactivate")
                      : t("actions.activate")}
                  </button>
                ) : null}
              </div>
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
