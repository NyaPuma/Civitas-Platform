"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  SERVICE_STATUS_VALUES,
  type LocaleCode,
  type ServiceStatusReport,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";

export function ServiceStatusBoard({
  initialReports,
  canWrite,
}: {
  initialReports: ServiceStatusReport[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [reports, setReports] = useState<ServiceStatusReport[]>(initialReports);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/service-status", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serviceKey: String(form.get("serviceKey") ?? ""),
          label: String(form.get("label") ?? ""),
          status: String(form.get("status") ?? "ok"),
          note: String(form.get("note") ?? "") || undefined,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("update failed");
      const saved = (await response.json()) as ServiceStatusReport;
      setReports((current) => {
        const rest = current.filter((item) => item.serviceKey !== saved.serviceKey);
        return [...rest, saved].sort((a, b) => a.label.localeCompare(b.label));
      });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <ul className="record-list">
        {reports.map((report) => (
          <li key={report.id}>
            <strong>{report.label}</strong> —{" "}
            {t(`serviceStatus.${report.status}` as "serviceStatus.ok")}
            {report.note ? <p>{report.note}</p> : null}
            <p>
              {t("serviceStatus.updatedAt", {
                date: formatDateTime(locale, new Date(report.updatedAt)),
              })}
            </p>
          </li>
        ))}
      </ul>
      {canWrite ? (
        <form onSubmit={onSubmit} className="stack">
          <label>
            {t("serviceStatus.key")}
            <input name="serviceKey" required pattern="[a-z0-9][a-z0-9-]{1,58}[a-z0-9]" />
          </label>
          <label>
            {t("serviceStatus.label")}
            <input name="label" required minLength={2} maxLength={120} />
          </label>
          <label>
            {t("serviceStatus.status")}
            <select name="status" defaultValue="ok">
              {SERVICE_STATUS_VALUES.map((status) => (
                <option key={status} value={status}>
                  {t(`serviceStatus.${status}` as "serviceStatus.ok")}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("serviceStatus.note")}
            <input name="note" maxLength={1000} />
          </label>
          <button type="submit" className="button" disabled={pending}>
            {t("serviceStatus.update")}
          </button>
          {error ? <p role="alert">{t("serviceStatus.error")}</p> : null}
        </form>
      ) : null}
    </div>
  );
}
