"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { ListNoticesResponse, Notice } from "@civitas/contracts";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});

export interface NoticeBoardProps {
  initialNotices: Notice[];
  canWrite: boolean;
}

export function NoticeBoard({ initialNotices, canWrite }: NoticeBoardProps) {
  const [notices, setNotices] = useState<Notice[]>(initialNotices);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/notices", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListNoticesResponse;
    setNotices(body.items);
  }, []);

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
        }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? "Could not create the notice");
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
      setError(payload?.error?.message ?? "Could not update the notice");
    }
    await refresh();
  }

  return (
    <div className="stack">
      {canWrite ? (
        <form className="form" onSubmit={createNotice}>
          <div className="row-form">
            <label className="field grow">
              <span>Title</span>
              <input name="title" required minLength={3} maxLength={200} />
            </label>
            <label className="field">
              <span>Severity</span>
              <select name="severity" defaultValue="info">
                <option value="info">info</option>
                <option value="warning">warning</option>
                <option value="danger">danger</option>
              </select>
            </label>
            <label className="field">
              <span>Visibility</span>
              <select name="visibility" defaultValue="public">
                <option value="public">public</option>
                <option value="internal">internal</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Body</span>
            <textarea name="body" required minLength={3} maxLength={20000} rows={3} />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Create draft"}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {notices.length === 0 ? (
        <p className="muted">No notices yet for this municipality.</p>
      ) : (
        <ul className="notice-list">
          {notices.map((notice) => (
            <li key={notice.id} className="notice">
              <div className="incident-main">
                <span className={`severity severity-${notice.severity}`}>
                  {notice.severity}
                </span>
                <strong>{notice.title}</strong>
                <span className="badge">{notice.status}</span>
                <span className="badge">{notice.visibility}</span>
              </div>
              <p>{notice.body}</p>
              <div className="incident-meta">
                <span className="muted">
                  {dateFormat.format(new Date(notice.createdAt))} UTC · v
                  {notice.version}
                </span>
                {canWrite ? (
                  <span className="masthead-actions">
                    {notice.status !== "published" ? (
                      <button
                        className="button"
                        type="button"
                        onClick={() => void transition(notice, "published")}
                      >
                        Publish
                      </button>
                    ) : null}
                    {notice.status !== "archived" ? (
                      <button
                        className="button ghost"
                        type="button"
                        onClick={() => void transition(notice, "archived")}
                      >
                        Archive
                      </button>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
