"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { Toponym } from "@civitas/contracts";

export function ToponymyBoard({
  initialToponyms,
  canWrite,
}: {
  initialToponyms: Toponym[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const [toponyms, setToponyms] = useState(initialToponyms);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/toponyms?limit=100", { cache: "no-store" });
    if (response.ok) setToponyms(((await response.json()) as { items: Toponym[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/toponyms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        streetName: String(form.get("streetName") ?? ""),
        parish: String(form.get("parish") ?? ""),
        postalCode: String(form.get("postalCode") ?? "") || undefined,
        previousNames: String(form.get("previousNames") ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
        notes: String(form.get("notes") ?? "") || undefined,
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
        {toponyms.map((toponym) => (
          <li key={toponym.id}>
            <strong>{toponym.streetName}</strong> — {toponym.parish}
            {toponym.postalCode ? (
              <>
                {" "}· <bdi dir="ltr">{toponym.postalCode}</bdi>
              </>
            ) : null}
            {toponym.previousNames.length ? (
              <p>
                {t("territory.toponymyPrevious")}: {toponym.previousNames.join(", ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {canWrite ? (
        <form onSubmit={onCreate} className="stack">
          <label>{t("territory.toponymyStreet")}<input name="streetName" required minLength={2} /></label>
          <label>{t("territory.toponymyParish")}<input name="parish" required /></label>
          <label>{t("territory.toponymyPostal")}<input name="postalCode" placeholder="1000-100" pattern="\d{4}-\d{3}" /></label>
          <label>{t("territory.toponymyPrevious")}<input name="previousNames" /></label>
          <label>{t("fields.internalNotes")}<textarea name="notes" rows={2} /></label>
          <button className="button" type="submit">{t("territory.toponymyCreate")}</button>
        </form>
      ) : null}
    </div>
  );
}
