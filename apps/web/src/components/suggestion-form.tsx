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
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState(false);

  function useGps() {
    setGpsError(false);
    if (!navigator.geolocation) {
      setGpsError(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPoint({
          lon: position.coords.longitude,
          lat: position.coords.latitude,
        });
      },
      () => setGpsError(true),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function uploadPhoto(trackingCode: string, file: File): Promise<boolean> {
    try {
      // Re-encode through a canvas: this strips EXIF/metadata and bounds size.
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return false;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.85),
      );
      if (!blob) return false;
      const response = await fetch(
        `/api/public/reports/${encodeURIComponent(trackingCode)}/photos`,
        {
          method: "POST",
          headers: { "content-type": "image/jpeg" },
          body: blob,
          signal: AbortSignal.timeout(15_000),
        },
      );
      return response.ok;
    } catch {
      return false;
    }
  }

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
      if (photo) {
        const ok = await uploadPhoto(parsed.data.trackingCode, photo);
        setPhotoStatus(ok ? t("suggest.photoDone") : t("suggest.photoFailed"));
        setPhoto(null);
      }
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
      <div className="inline-form">
        <button type="button" className="button-secondary" onClick={useGps}>
          {t("suggest.gps")}
        </button>
        {gpsError ? (
          <span role="alert">{t("suggest.gpsFailed")}</span>
        ) : null}
      </div>

      <label className="field">
        <span>{t("suggest.photo")}</span>
        <input
          type="file"
          accept="image/*"
          onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
        />
        <span className="muted">{t("suggest.photoHint")}</span>
      </label>
      {photoStatus ? <p role="status">{photoStatus}</p> : null}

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
