"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ROAD_CLOSURE_REASONS,
  type LocaleCode,
  type RoadClosure,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";

export function RoadClosuresBoard({
  initialClosures,
  canWrite,
}: {
  initialClosures: RoadClosure[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [closures, setClosures] = useState(initialClosures);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/protection/road-closures?limit=100", { cache: "no-store" });
    if (response.ok) setClosures(((await response.json()) as { items: RoadClosure[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/protection/road-closures", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: String(form.get("title") ?? ""),
        streetLabel: String(form.get("streetLabel") ?? ""),
        reason: String(form.get("reason") ?? "other"),
        detourText: String(form.get("detourText") ?? "") || undefined,
        startsAt: new Date(String(form.get("startsAt") ?? "")).toISOString(),
        endsAt: new Date(String(form.get("endsAt") ?? "")).toISOString(),
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refresh();
  }

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
      <ul className="record-list">
        {closures.map((closure) => (
          <li key={closure.id}>
            <strong>{closure.title}</strong> — {closure.streetLabel} ({closure.reason})
            <p>
              {formatDateTime(locale, new Date(closure.startsAt))} →{" "}
              {formatDateTime(locale, new Date(closure.endsAt))}
            </p>
            {closure.detourText ? <p>{closure.detourText}</p> : null}
          </li>
        ))}
      </ul>
      {canWrite ? (
        <form onSubmit={onCreate} className="stack">
          <label>{t("fields.title")}<input name="title" required minLength={3} /></label>
          <label>{t("protection.closureStreet")}<input name="streetLabel" required /></label>
          <label>
            {t("protection.closureReason")}
            <select name="reason" defaultValue="works">
              {ROAD_CLOSURE_REASONS.map((reason) => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
          </label>
          <label>{t("protection.closureDetour")}<input name="detourText" /></label>
          <label>{t("protection.closureStart")}<input name="startsAt" type="datetime-local" required /></label>
          <label>{t("protection.closureEnd")}<input name="endsAt" type="datetime-local" required /></label>
          <button className="button" type="submit">{t("protection.closureCreate")}</button>
        </form>
      ) : null}
    </div>
  );
}
