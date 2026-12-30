"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { LocaleCode, UserSession } from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";

export function SessionsBoard() {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const router = useRouter();
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/sessions", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return;
      const body = (await response.json()) as { items: UserSession[] };
      setSessions(body.items);
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function revoke(session: UserSession) {
    setError(null);
    try {
      const response = await fetch(`/api/auth/sessions/${session.id}`, {
        method: "DELETE",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("revoke failed");
      if (session.current) {
        router.replace("/login");
        router.refresh();
        return;
      }
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  async function exportData() {
    setError(null);
    try {
      const response = await fetch("/api/auth/me/export", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("export failed");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "civitas-data-export.json";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  async function onDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm(t("settings.deleteAccountBody"))) return;
    setPending(true);
    setError(null);
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    try {
      const response = await fetch("/api/auth/me", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("delete failed");
      router.replace("/login");
      router.refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <p>{t("settings.sessionsBody")}</p>
      <ul className="record-list">
        {sessions.map((session) => (
          <li key={session.id}>
            <strong>
              {formatDateTime(locale, new Date(session.createdAt))}
              {session.current ? ` · ${t("settings.sessionsCurrent")}` : ""}
            </strong>
            <p>
              {session.lastUsedAt
                ? formatDateTime(locale, new Date(session.lastUsedAt))
                : "—"}
            </p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => void revoke(session)}
            >
              {t("settings.sessionsRevoke")}
            </button>
          </li>
        ))}
      </ul>
      <div className="inline-form">
        <button type="button" className="button" onClick={() => void exportData()}>
          {t("settings.exportData")}
        </button>
      </div>
      <form onSubmit={onDelete} className="inline-form">
        <label>
          {t("settings.deletePassword")}
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        <button type="submit" className="button-secondary" disabled={pending}>
          {t("settings.deleteAccount")}
        </button>
      </form>
      <p className="muted">{t("settings.deleteAccountBody")}</p>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
