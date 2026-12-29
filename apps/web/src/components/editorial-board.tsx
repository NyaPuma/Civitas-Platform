"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  EditorialArticle,
  ListEditorialArticlesResponse,
  LocaleCode,
  Pagination,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { CivicPagination } from "./civic/civic-pagination";

export interface EditorialBoardProps {
  initialArticles: EditorialArticle[];
  initialPagination?: Pagination;
  canWrite: boolean;
  canReview: boolean;
}

export function EditorialBoard({
  initialArticles,
  initialPagination,
  canWrite,
  canReview,
}: EditorialBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [articles, setArticles] = useState<EditorialArticle[]>(initialArticles);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reviewNoteId, setReviewNoteId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [shown, setShown] = useState(8);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/editorial/articles", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListEditorialArticlesResponse;
    setArticles(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/editorial/articles?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListEditorialArticlesResponse;
      setArticles((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createArticle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/editorial/articles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          body: data.get("body"),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("editorial.createFailed"));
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

  async function updateArticle(
    event: FormEvent<HTMLFormElement>,
    article: EditorialArticle,
  ) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/editorial/articles/${article.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          body: data.get("body"),
          expectedVersion: article.version,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("editorial.updateFailed"));
        return;
      }
      setEditingId(null);
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function action(
    article: EditorialArticle,
    actionName: "submit" | "approve" | "request-changes" | "archive",
    extra?: Record<string, unknown>,
  ) {
    setError(null);
    const response = await fetch(
      `/api/editorial/articles/${article.id}/${actionName}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: article.version,
          ...extra,
        }),
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(payload?.error?.message ?? t("editorial.actionFailed"));
    }
    setReviewNoteId(null);
    await refresh();
  }

  function approveWithPublishAt(article: EditorialArticle) {
    // Default to now; user can adjust via the publishAt field if needed
    const publishAt = new Date().toISOString();
    void action(article, "approve", { publishAt });
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("editorial.createDraft")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createArticle}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.title")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
            </div>
            <label className="field">
              <span>{t("fields.body")}</span>
              <textarea name="body" required minLength={3} maxLength={20000} rows={4} />
            </label>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.saving") : t("editorial.createDraft")}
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
          onClick={() => {
            setStatusFilter("all");
            setShown(8);
          }}
        >
          {articles.length}
        </button>
        {(["draft", "in_review", "approved", "archived"] as const).map((status) => (
          <button
            key={status}
            type="button"
            className="civic-filter-chip"
            aria-pressed={statusFilter === status}
            onClick={() => {
              setStatusFilter(status);
              setShown(8);
            }}
          >
            {domainLabel(t, "editorialStatus", status)} (
            {articles.filter((a) => a.status === status).length})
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
            ? articles
            : articles.filter((a) => a.status === statusFilter);
        if (visible.length === 0) {
          return <p className="muted">{t("editorial.emptyBoard")}</p>;
        }
        return (
          <>
            <ul className="notice-list">
              {visible.slice(0, shown).map((article) => (
            <li key={article.id} className="notice">
              {editingId === article.id ? (
                <form
                  className="form"
                  onSubmit={(e) => void updateArticle(e, article)}
                >
                  <label className="field">
                    <span>{t("fields.title")}</span>
                    <input
                      name="title"
                      required
                      minLength={3}
                      maxLength={200}
                      defaultValue={article.title}
                    />
                  </label>
                  <label className="field">
                    <span>{t("fields.body")}</span>
                    <textarea
                      name="body"
                      required
                      minLength={3}
                      maxLength={20000}
                      rows={4}
                      defaultValue={article.body}
                    />
                  </label>
                  <div className="masthead-actions">
                    <button className="button" type="submit" disabled={pending}>
                      {t("actions.saving")}
                    </button>
                    <button
                      className="button ghost"
                      type="button"
                      onClick={() => setEditingId(null)}
                    >
                      {t("actions.cancel")}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="incident-main">
                    <strong>{article.title}</strong>
                    <span className="badge">
                      {domainLabel(t, "editorialStatus", article.status)}
                    </span>
                  </div>
                  <p>{article.body}</p>
                  <div className="incident-meta">
                    <span className="muted">
                      {t("editorial.meta", {
                        date: formatDateTime(
                          locale,
                          new Date(article.createdAt),
                          "UTC",
                        ),
                        version: article.version,
                      })}
                    </span>
                    {article.publishAt ? (
                      <span className="muted">
                        {t("editorial.publishAt", {
                          date: formatDateTime(
                            locale,
                            new Date(article.publishAt),
                            "UTC",
                          ),
                        })}
                      </span>
                    ) : null}
                  </div>
                  <div className="masthead-actions">
                    {canWrite && article.status === "draft" ? (
                      <>
                        <button
                          className="button ghost"
                          type="button"
                          onClick={() => setEditingId(article.id)}
                        >
                          {t("actions.edit")}
                        </button>
                        <button
                          className="button"
                          type="button"
                          onClick={() => void action(article, "submit")}
                        >
                          {t("editorial.submitForReview")}
                        </button>
                      </>
                    ) : null}
                    {canReview && article.status === "in_review" ? (
                      <>
                        <button
                          className="button"
                          type="button"
                          onClick={() => approveWithPublishAt(article)}
                        >
                          {t("editorial.approve")}
                        </button>
                        <button
                          className="button ghost"
                          type="button"
                          onClick={() =>
                            setReviewNoteId(
                              reviewNoteId === article.id ? null : article.id,
                            )
                          }
                        >
                          {t("editorial.requestChanges")}
                        </button>
                      </>
                    ) : null}
                    {canReview && article.status === "approved" ? (
                      <button
                        className="button ghost"
                        type="button"
                        onClick={() => void action(article, "archive")}
                      >
                        {t("actions.archive")}
                      </button>
                    ) : null}
                  </div>
                  {reviewNoteId === article.id ? (
                    <form
                      className="form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget);
                        void action(article, "request-changes", {
                          note: data.get("note"),
                        });
                      }}
                    >
                      <label className="field">
                        <span>{t("fields.internalNotes")}</span>
                        <textarea
                          name="note"
                          required
                          minLength={1}
                          maxLength={2000}
                          rows={2}
                        />
                      </label>
                      <button className="button" type="submit">
                        {t("editorial.sendChanges")}
                      </button>
                    </form>
                  ) : null}
                </>
              )}
            </li>
            ))}
          </ul>
          <CivicPagination
            shown={shown}
            total={visible.length}
            step={8}
            moreLabel={t("actions.loadMore")}
            onShowMore={() => setShown((prev) => prev + 8)}
            onShowLess={() => setShown(8)}
          />
          </>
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
