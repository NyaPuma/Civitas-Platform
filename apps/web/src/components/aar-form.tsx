"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

export function AarForm({
  incidentId,
  initialLessons,
  initialRecommendations,
}: {
  incidentId: string;
  initialLessons: string;
  initialRecommendations: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/incidents/${incidentId}/aar`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lessonsLearned: String(form.get("lessonsLearned") ?? ""),
          recommendations: String(form.get("recommendations") ?? ""),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("save failed");
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <label>
        {t("protection.aarLessons")}
        <textarea name="lessonsLearned" rows={4} defaultValue={initialLessons} maxLength={10000} />
      </label>
      <label>
        {t("protection.aarRecommendations")}
        <textarea name="recommendations" rows={4} defaultValue={initialRecommendations} maxLength={10000} />
      </label>
      <button className="button" type="submit" disabled={pending}>
        {t("protection.aarSave")}
      </button>
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
    </form>
  );
}
