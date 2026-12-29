"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  JobPosting,
  ListJobPostingsResponse,
  LocaleCode,
  Pagination,
} from "@civitas/contracts";
import { JOB_EMPLOYMENT_TYPES } from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { CivicPagination } from "./civic/civic-pagination";

export interface JobBoardProps {
  initialJobs: JobPosting[];
  initialPagination?: Pagination;
  canWrite: boolean;
}

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function JobBoard({
  initialJobs,
  initialPagination,
  canWrite,
}: JobBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [jobs, setJobs] = useState<JobPosting[]>(initialJobs);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [shown, setShown] = useState(8);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/jobs", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return;
    const body = (await response.json()) as ListJobPostingsResponse;
    setJobs(body.items);
    if (body.pagination) setPagination(body.pagination);
  }, []);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/jobs?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListJobPostingsResponse;
      setJobs((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          department: data.get("department"),
          description: data.get("description"),
          requirements: data.get("requirements") || undefined,
          location: data.get("location") || undefined,
          employmentType: data.get("employmentType"),
          applicationDeadline: new Date(
            String(data.get("applicationDeadline")),
          ).toISOString(),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("jobs.createFailed"));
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

  async function updateJob(
    event: FormEvent<HTMLFormElement>,
    job: JobPosting,
  ) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          department: data.get("department"),
          description: data.get("description"),
          requirements: data.get("requirements") || undefined,
          location: data.get("location") || undefined,
          employmentType: data.get("employmentType"),
          applicationDeadline: new Date(
            String(data.get("applicationDeadline")),
          ).toISOString(),
          expectedVersion: job.version,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("jobs.updateFailed"));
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
    job: JobPosting,
    actionName: "publish" | "close",
  ) {
    setError(null);
    const response = await fetch(`/api/jobs/${job.id}/${actionName}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: job.version }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(payload?.error?.message ?? t("jobs.actionFailed"));
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("jobs.createDraft")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createJob}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.title")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
              <label className="field">
                <span>{t("fields.department")}</span>
                <input name="department" required minLength={2} maxLength={200} />
              </label>
            </div>
            <label className="field">
              <span>{t("fields.description")}</span>
              <textarea name="description" required minLength={3} maxLength={20000} rows={4} />
            </label>
            <label className="field">
              <span>{t("fields.requirements")}</span>
              <textarea name="requirements" maxLength={10000} rows={3} />
            </label>
            <div className="row-form">
              <label className="field">
                <span>{t("fields.location")}</span>
                <input name="location" maxLength={200} />
              </label>
              <label className="field">
                <span>{t("fields.employmentType")}</span>
                <select name="employmentType" defaultValue="full_time">
                  {JOB_EMPLOYMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {domainLabel(t, "jobEmploymentType", type)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("fields.applicationDeadline")}</span>
                <input
                  name="applicationDeadline"
                  type="datetime-local"
                  required
                  defaultValue={toLocalDateTimeInput(
                    new Date(Date.now() + 30 * 86_400_000).toISOString(),
                  )}
                />
              </label>
            </div>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.saving") : t("jobs.createDraft")}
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
          {jobs.length}
        </button>
        {(["draft", "published", "closed"] as const).map((status) => (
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
            {domainLabel(t, "jobStatus", status)} (
            {jobs.filter((j) => j.status === status).length})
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
            ? jobs
            : jobs.filter((j) => j.status === statusFilter);
        if (visible.length === 0) {
          return <p className="muted">{t("jobs.emptyBoard")}</p>;
        }
        return (
          <>
            <ul className="notice-list">
              {visible.slice(0, shown).map((job) => (
            <li key={job.id} className="notice">
              {editingId === job.id ? (
                <form
                  className="form"
                  onSubmit={(e) => void updateJob(e, job)}
                >
                  <label className="field">
                    <span>{t("fields.title")}</span>
                    <input
                      name="title"
                      required
                      minLength={3}
                      maxLength={200}
                      defaultValue={job.title}
                    />
                  </label>
                  <label className="field">
                    <span>{t("fields.department")}</span>
                    <input
                      name="department"
                      required
                      minLength={2}
                      maxLength={200}
                      defaultValue={job.department}
                    />
                  </label>
                  <label className="field">
                    <span>{t("fields.description")}</span>
                    <textarea
                      name="description"
                      required
                      minLength={3}
                      maxLength={20000}
                      rows={4}
                      defaultValue={job.description}
                    />
                  </label>
                  <label className="field">
                    <span>{t("fields.requirements")}</span>
                    <textarea
                      name="requirements"
                      maxLength={10000}
                      rows={3}
                      defaultValue={job.requirements ?? ""}
                    />
                  </label>
                  <div className="row-form">
                    <label className="field">
                      <span>{t("fields.location")}</span>
                      <input
                        name="location"
                        maxLength={200}
                        defaultValue={job.location ?? ""}
                      />
                    </label>
                    <label className="field">
                      <span>{t("fields.employmentType")}</span>
                      <select
                        name="employmentType"
                        defaultValue={job.employmentType}
                      >
                        {JOB_EMPLOYMENT_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {domainLabel(t, "jobEmploymentType", type)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{t("fields.applicationDeadline")}</span>
                      <input
                        name="applicationDeadline"
                        type="datetime-local"
                        required
                        defaultValue={toLocalDateTimeInput(
                          job.applicationDeadline,
                        )}
                      />
                    </label>
                  </div>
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
                    <strong>{job.title}</strong>
                    <span className="badge">{job.department}</span>
                    <span className="badge">
                      {domainLabel(t, "jobStatus", job.status)}
                    </span>
                    <span className="badge">
                      {domainLabel(t, "jobEmploymentType", job.employmentType)}
                    </span>
                  </div>
                  <p>{job.description}</p>
                  <div className="incident-meta">
                    <span className="muted">
                      {t("jobs.deadline", {
                        date: formatDateTime(
                          locale,
                          new Date(job.applicationDeadline),
                          "UTC",
                        ),
                      })}
                    </span>
                    <span className="muted">
                      {t("jobs.meta", {
                        date: formatDateTime(
                          locale,
                          new Date(job.createdAt),
                          "UTC",
                        ),
                        version: job.version,
                      })}
                    </span>
                  </div>
                  {canWrite ? (
                    <div className="masthead-actions">
                      {job.status === "draft" ? (
                        <>
                          <button
                            className="button ghost"
                            type="button"
                            onClick={() => setEditingId(job.id)}
                          >
                            {t("actions.edit")}
                          </button>
                          <button
                            className="button"
                            type="button"
                            onClick={() => void action(job, "publish")}
                          >
                            {t("actions.publish")}
                          </button>
                        </>
                      ) : null}
                      {job.status === "published" ? (
                        <button
                          className="button ghost"
                          type="button"
                          onClick={() => void action(job, "close")}
                        >
                          {t("jobs.closePosition")}
                        </button>
                      ) : null}
                    </div>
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
