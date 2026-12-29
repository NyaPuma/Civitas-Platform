"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { Faq } from "@civitas/contracts";

export function FaqBoard({
  initialFaqs,
  canWrite,
}: {
  initialFaqs: Faq[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const [faqs, setFaqs] = useState<Faq[]>(initialFaqs);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/faqs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question: String(form.get("question") ?? ""),
          answer: String(form.get("answer") ?? ""),
          category: String(form.get("category") ?? "general") || "general",
          sortOrder: Number(form.get("sortOrder") ?? 0),
          published: form.get("published") === "on",
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("create failed");
      const created = (await response.json()) as Faq;
      setFaqs((current) =>
        [...current, created].sort((a, b) =>
          a.category === b.category
            ? a.sortOrder - b.sortOrder
            : a.category.localeCompare(b.category),
        ),
      );
      event.currentTarget.reset();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function togglePublished(faq: Faq) {
    setError(false);
    try {
      const response = await fetch(`/api/faqs/${faq.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          published: !faq.published,
          expectedVersion: faq.version,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("update failed");
      const updated = (await response.json()) as Faq;
      setFaqs((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch {
      setError(true);
    }
  }

  return (
    <div className="stack">
      {canWrite ? (
        <form onSubmit={onSubmit} className="stack">
          <label>
            {t("faq.question")}
            <input name="question" required minLength={3} maxLength={300} />
          </label>
          <label>
            {t("faq.answer")}
            <textarea name="answer" required minLength={3} maxLength={10000} rows={4} />
          </label>
          <label>
            {t("faq.category")}
            <input name="category" defaultValue="general" maxLength={60} />
          </label>
          <label>
            {t("faq.sortOrder")}
            <input name="sortOrder" type="number" min={0} max={100000} defaultValue={0} />
          </label>
          <label>
            <input name="published" type="checkbox" /> {t("faq.published")}
          </label>
          <button type="submit" className="button" disabled={pending}>
            {t("faq.create")}
          </button>
          {error ? <p role="alert">{t("faq.error")}</p> : null}
        </form>
      ) : null}
      <ul className="record-list">
        {faqs.map((faq) => (
          <li key={faq.id}>
            <strong>{faq.question}</strong>
            <p>{faq.answer}</p>
            <p>
              {faq.category} · {faq.published ? t("faq.published") : "—"}
            </p>
            {canWrite ? (
              <button type="button" className="button-secondary" onClick={() => void togglePublished(faq)}>
                {faq.published ? "—" : t("faq.published")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
