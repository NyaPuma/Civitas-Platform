"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  PRIVACY_REQUEST_KINDS,
  PRIVACY_REQUEST_STATUSES,
  type LocaleCode,
  type PrivacyRequest,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";

export function PrivacyBoard() {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [requests, setRequests] = useState<PrivacyRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/privacy-requests", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return;
      setRequests(((await response.json()) as { items: PrivacyRequest[] }).items);
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/privacy-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: String(form.get("kind") ?? "access"),
          subjectEmail: String(form.get("subjectEmail") ?? ""),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("create failed");
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function setStatus(request: PrivacyRequest, status: string) {
    setError(null);
    try {
      const response = await fetch(`/api/privacy-requests/${request.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("update failed");
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  return (
    <div className="stack">
      <p>{t("settings.privacyBody")}</p>
      <form onSubmit={onCreate} className="inline-form">
        <label>
          {t("settings.privacyKind")}
          <select name="kind" defaultValue="access">
            {PRIVACY_REQUEST_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`privacy.kinds.${kind}` as "privacy.kinds.access")}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("settings.privacySubject")}
          <input name="subjectEmail" type="email" required />
        </label>
        <button className="button" type="submit" disabled={pending}>
          {t("settings.privacyCreate")}
        </button>
      </form>
      <ul className="record-list">
        {requests.map((request) => (
          <li key={request.id}>
            <strong>
              {t(`privacy.kinds.${request.kind}` as "privacy.kinds.access")} —{" "}
              <bdi dir="ltr">{request.subjectEmail}</bdi>
            </strong>
            <p>
              {t(`privacy.statuses.${request.status}` as "privacy.statuses.received")} ·{" "}
              {t("settings.privacyDue")}:{" "}
              {formatDateTime(locale, new Date(request.dueAt))}
            </p>
            {request.notes ? <p>{request.notes}</p> : null}
            <label>
              {t("settings.privacyStatus")}
              <select
                value={request.status}
                onChange={(event) => void setStatus(request, event.target.value)}
              >
                {PRIVACY_REQUEST_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`privacy.statuses.${status}` as "privacy.statuses.received")}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ul>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
