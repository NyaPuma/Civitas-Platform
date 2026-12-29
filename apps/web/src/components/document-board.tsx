"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  Document,
  ListDocumentsResponse,
  LocaleCode,
  Pagination,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { useRealtime } from "@/lib/use-realtime";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";

const CATEGORIES: Document["category"][] = [
  "notice",
  "plan",
  "report",
  "map",
  "media",
  "other",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DocumentBoardProps {
  initialDocuments: Document[];
  initialPagination?: Pagination;
  realtimePort: string | null;
  canWrite: boolean;
}

export function DocumentBoard({
  initialDocuments,
  initialPagination,
  realtimePort,
  canWrite,
}: DocumentBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [documents, setDocuments] = useState<Document[]>(initialDocuments);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useRealtime({
    port: realtimePort,
    topic: "documents",
    onEvent: () => void refresh(),
  });

  const refresh = useCallback(async () => {
    const response = await fetch("/api/documents", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListDocumentsResponse;
    setDocuments(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/documents?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListDocumentsResponse;
      setDocuments((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) {
      setError(t("documents.chooseFile"));
      setPending(false);
      return;
    }
    try {
      const response = await fetch("/api/documents", {
        method: "POST",
        headers: {
          "content-type": file.type || "application/octet-stream",
          "x-document-title": String(data.get("title") || file.name),
          "x-document-category": String(data.get("category") || "other"),
          "x-filename": file.name,
        },
        body: file,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("documents.uploadFailed"));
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

  async function togglePublic(document: Document) {
    setError(null);
    const response = await fetch(`/api/documents/${document.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ public: !document.public }),
    });
    if (!response.ok) setError(t("documents.visibilityFailed"));
    await refresh();
  }

  async function remove(document: Document) {
    if (!window.confirm(t("documents.confirmDelete", { title: document.title })))
      return;
    setError(null);
    const response = await fetch(`/api/documents/${document.id}`, {
      method: "DELETE",
    });
    if (!response.ok) setError(t("documents.deleteFailed"));
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("actions.upload")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form row-form" onSubmit={upload}>
            <label className="field grow">
              <span>{t("fields.title")}</span>
              <input name="title" maxLength={200} />
            </label>
            <label className="field">
              <span>{t("fields.category")}</span>
              <select name="category" defaultValue="other">
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {domainLabel(t, "documentCategory", category)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field grow">
              <span>{t("documents.fileLabel")}</span>
              <input name="file" type="file" required />
            </label>
            <button className="button" type="submit" disabled={pending}>
              {pending ? t("documents.uploading") : t("actions.upload")}
            </button>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {documents.length === 0 ? (
        <p className="muted">{t("documents.emptyBoard")}</p>
      ) : (
        <ul className="resource-list">
          {documents.map((document) => (
            <li key={document.id} className="resource-item">
              <div className="resource-main">
                <span className="badge">
                  {domainLabel(t, "documentCategory", document.category)}
                </span>
                <span className="badge">
                  {document.public
                    ? t("documents.public")
                    : t("documents.private")}
                </span>
                <strong>{document.title}</strong>
                <span className="muted">
                  {t("documents.meta", {
                    filename: document.filename,
                    size: formatBytes(document.sizeBytes),
                    date: formatDateTime(
                      locale,
                      new Date(document.createdAt),
                      "UTC",
                    ),
                  })}
                </span>
              </div>
              <div className="resource-main">
                <a
                  className="button ghost"
                  href={`/api/documents/${document.id}`}
                >
                  {t("actions.download")}
                </a>
                {canWrite ? (
                  <>
                    <button
                      className="button ghost"
                      type="button"
                      onClick={() => void togglePublic(document)}
                    >
                      {document.public
                        ? t("documents.makePrivate")
                        : t("documents.makePublic")}
                    </button>
                    <button
                      className="button ghost"
                      type="button"
                      onClick={() => void remove(document)}
                    >
                      {t("actions.delete")}
                    </button>
                  </>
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
