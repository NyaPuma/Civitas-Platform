"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  ListNoticesResponse,
  Notice,
  LocaleCode,
  Pagination,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";

export interface NoticeBoardProps {
  initialNotices: Notice[];
  initialPagination?: Pagination;
  canWrite: boolean;
}

export function NoticeBoard({
  initialNotices,
  initialPagination,
  canWrite,
}: NoticeBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [notices, setNotices] = useState<Notice[]>(initialNotices);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/notices", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListNoticesResponse;
    setNotices(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/notices?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListNoticesResponse;
      setNotices((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createNotice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/notices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          body: data.get("body"),
          severity: data.get("severity"),
          visibility: data.get("visibility"),
          affectedArea: data.get("affectedArea") || undefined,
          guidance: data.get("guidance") || undefined,
        }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("notices.createFailed"));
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

  async function transition(notice: Notice, status: "published" | "archived") {
    setError(null);
    const response = await fetch(`/api/notices/${notice.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, expectedVersion: notice.version }),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(payload?.error?.message ?? t("notices.updateFailed"));
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("notices.createDraft")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createNotice}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.title")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
              <label className="field">
                <span>{t("fields.severity")}</span>
                <select name="severity" defaultValue="info">
                  <option value="info">
                    {domainLabel(t, "noticeSeverity", "info")}
                  </option>
                  <option value="warning">
                    {domainLabel(t, "noticeSeverity", "warning")}
                  </option>
                  <option value="danger">
                    {domainLabel(t, "noticeSeverity", "danger")}
                  </option>
                </select>
              </label>
              <label className="field">
                <span>{t("fields.visibility")}</span>
                <select name="visibility" defaultValue="public">
                  <option value="public">
                    {domainLabel(t, "noticeVisibility", "public")}
                  </option>
                  <option value="internal">
                    {domainLabel(t, "noticeVisibility", "internal")}
                  </option>
                </select>
              </label>
            </div>
            <label className="field">
              <span>{t("fields.body")}</span>
              <textarea name="body" required minLength={3} maxLength={20000} rows={3} />
            </label>
            <label className="field">
              <span>{t("alertBanner.affectedArea")}</span>
              <input name="affectedArea" maxLength={200} />
            </label>
            <label className="field">
              <span>{t("alertBanner.guidance")}</span>
              <textarea name="guidance" maxLength={2000} rows={2} />
            </label>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.saving") : t("notices.createDraft")}
              </button>
            </div>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      <div className="civic-filter-bar" role="group" aria-label={t("fields.status")}>
        <button
          type="button"
          className="civic-filter-chip"
          aria-pressed={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        >
          {notices.length}
        </button>
        {(["draft", "published", "archived"] as const).map((status) => (
          <button
            key={status}
            type="button"
            className="civic-filter-chip"
            aria-pressed={statusFilter === status}
            onClick={() => setStatusFilter(status)}
          >
            {domainLabel(t, "noticeStatus", status)} (
            {notices.filter((n) => n.status === status).length})
          </button>
        ))}
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {(() => {
        const visible =
          statusFilter === "all"
            ? notices
            : notices.filter((n) => n.status === statusFilter);
        if (visible.length === 0) {
          return <p className="muted">{t("notices.emptyBoard")}</p>;
        }
        return (
          <ul className="notice-list">
            {visible.map((notice) => (
            <li key={notice.id} className="notice">
              <div className="incident-main">
                <span className={`severity severity-${notice.severity}`}>
                  {domainLabel(t, "noticeSeverity", notice.severity)}
                </span>
                <strong>{notice.title}</strong>
                <span className="badge">
                  {domainLabel(t, "noticeStatus", notice.status)}
                </span>
                <span className="badge">
                  {domainLabel(t, "noticeVisibility", notice.visibility)}
                </span>
              </div>
              <p>{notice.body}</p>
              <div className="incident-meta">
                <span className="muted">
                  {t("notices.meta", {
                    date: formatDateTime(locale, new Date(notice.createdAt), "UTC"),
                    version: notice.version,
                  })}
                </span>
                {canWrite ? (
                  <span className="masthead-actions">
                    {notice.status !== "published" ? (
                      <button
                        className="button"
                        type="button"
                        onClick={() => void transition(notice, "published")}
                      >
                        {t("actions.publish")}
                      </button>
                    ) : null}
                    {notice.status !== "archived" ? (
                      <button
                        className="button ghost"
                        type="button"
                        onClick={() => void transition(notice, "archived")}
                      >
                        {t("actions.archive")}
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </li>
            ))}
          </ul>
        );
      })()}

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
