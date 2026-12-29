"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { ServiceDirectoryEntry } from "@civitas/contracts";
import { MUNICIPAL_SERVICE_SLUGS } from "@/lib/municipal-services";

export function ServiceDirectoryBoard({
  initialEntries,
}: {
  initialEntries: ServiceDirectoryEntry[];
}) {
  const t = useTranslations();
  const [entries, setEntries] = useState<ServiceDirectoryEntry[]>(initialEntries);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(false);
    const form = new FormData(event.currentTarget);
    const optional = (name: string) => String(form.get(name) ?? "").trim() || undefined;
    try {
      const response = await fetch("/api/service-directory", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serviceKey: String(form.get("serviceKey") ?? ""),
          requirements: optional("requirements"),
          feeText: optional("feeText"),
          deadlineText: optional("deadlineText"),
          hoursText: optional("hoursText"),
          submissionHref: optional("submissionHref"),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("save failed");
      const saved = (await response.json()) as ServiceDirectoryEntry;
      setEntries((current) => {
        const rest = current.filter((item) => item.serviceKey !== saved.serviceKey);
        return [...rest, saved].sort((a, b) => a.serviceKey.localeCompare(b.serviceKey));
      });
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  const field = (label: string, name: string) => (
    <label>
      {label}
      <textarea name={name} rows={2} />
    </label>
  );

  return (
    <div className="stack">
      <form onSubmit={onSubmit} className="stack">
        <label>
          {t("services.directoryTitle")}
          <select name="serviceKey" defaultValue={MUNICIPAL_SERVICE_SLUGS[0]}>
            {MUNICIPAL_SERVICE_SLUGS.map((slug) => (
              <option key={slug} value={slug}>
                {slug}
              </option>
            ))}
          </select>
        </label>
        {field(t("services.requirements"), "requirements")}
        {field(t("services.fees"), "feeText")}
        {field(t("services.deadlines"), "deadlineText")}
        {field(t("services.hours"), "hoursText")}
        <label>
          {t("services.submit")}
          <input name="submissionHref" placeholder="/suggest" maxLength={300} />
        </label>
        <button type="submit" className="button" disabled={pending}>
          {t("services.directorySave")}
        </button>
        {error ? <p role="alert">{t("services.error")}</p> : null}
      </form>
      <ul className="record-list">
        {entries.map((entry) => (
          <li key={entry.serviceKey}>
            <strong>{entry.serviceKey}</strong>
            {entry.requirements ? <p>{entry.requirements}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
