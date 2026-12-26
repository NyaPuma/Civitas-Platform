"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  REPORT_CATEGORIES,
  publicReportResponseSchema,
  type PublicReportResponse,
  type ReportCategory,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import type { BasemapConfig } from "@/lib/env.ts";
import { PointPicker, type MapPoint } from "./point-picker";

export interface SuggestionFormProps {
  basemap: BasemapConfig | null;
}

/**
 * Anonymous citizen report. Only the category, an optional short text and the
 * map point are sent; the API stores canonical values and decides the
 * incident's initial title/severity/type. The honeypot is invisible to people.
 */
export function SuggestionForm({ basemap }: SuggestionFormProps) {
  const t = useTranslations();
  const [point, setPoint] = useState<MapPoint | null>(null);
  const [category, setCategory] = useState<ReportCategory | "">("");
  const [text, setText] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [pending, setPending] = useState(false);
  const [receipt, setReceipt] = useState<PublicReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point || !category) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/public/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          category,
          ...(text.trim() ? { text: text.trim() } : {}),
          geometry: point,
          ...(honeypot ? { honeypot } : {}),
        }),
      });
      if (response.status === 429) {
        setError(t("suggest.rateLimited"));
        return;
      }
      if (!response.ok) {
        setError(t("suggest.failed"));
        return;
      }
      const parsed = publicReportResponseSchema.safeParse(
        await response.json().catch(() => null),
      );
      if (!parsed.success) {
        setError(t("suggest.failed"));
        return;
      }
      setReceipt(parsed.data);
      setCategory("");
      setText("");
      setPoint(null);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <PointPicker
        basemap={basemap}
        value={point}
        onChange={setPoint}
        ariaLabel={t("suggest.mapLabel")}
        className="suggest-map"
      />

      <label className="field">
        <span>{t("suggest.category")}</span>
        <select
          name="category"
          value={category}
          onChange={(event) =>
            setCategory(event.target.value as ReportCategory | "")
          }
          required
        >
          <option value="">{t("suggest.chooseCategory")}</option>
          {REPORT_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {domainLabel(t, "reportCategory", value)}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>{t("suggest.text")}</span>
        <textarea
          name="text"
          rows={4}
          maxLength={2000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <span className="muted">{t("suggest.textHint")}</span>
      </label>

      <div className="honeypot" aria-hidden="true">
        <label className="field">
          <span>{t("suggest.website")}</span>
          <input
            name="honeypot"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(event) => setHoneypot(event.target.value)}
          />
        </label>
      </div>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {receipt ? (
        <div
          className="card report-receipt"
          role="status"
          data-report-reference={receipt.reference}
          data-tracking-code={receipt.trackingCode}
          data-merged={receipt.merged}
        >
          <h2>{t("suggest.successTitle")}</h2>
          <p>
            {receipt.merged
              ? t("suggest.mergedBody", { reference: receipt.reference })
              : t("suggest.successBody", { reference: receipt.reference })}
          </p>
          <p>
            <span className="muted">{t("incidents.trackingCode")}</span>{" "}
            <code className="tracking-code" dir="ltr">
              {receipt.trackingCode}
            </code>
          </p>
          <Link
            className="button ghost"
            href={`/track?code=${encodeURIComponent(receipt.trackingCode)}`}
          >
            {t("suggest.trackLink")}
          </Link>
        </div>
      ) : null}

      <button
        className="button"
        type="submit"
        disabled={pending || !point || !category}
      >
        {pending ? t("suggest.submitting") : t("suggest.submit")}
      </button>
    </form>
  );
}
