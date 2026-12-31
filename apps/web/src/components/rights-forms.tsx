"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  WHISTLEBLOWING_CATEGORIES,
  type InformationRequestCreated,
  type InformationRequestStatusResult,
  type WhistleblowingReportCreated,
  type WhistleblowingStatus,
} from "@civitas/contracts";

async function postJson(url: string, payload: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}

export function WhistleblowingForm() {
  const t = useTranslations();
  const [created, setCreated] = useState<WhistleblowingReportCreated | null>(null);
  const [status, setStatus] = useState<WhistleblowingStatus | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/whistleblowing", {
        category: String(form.get("category") ?? "other"),
        body: String(form.get("body") ?? ""),
        pin: String(form.get("pin") ?? ""),
      })) as WhistleblowingReportCreated;
      setCreated(result);
      setStatus(null);
    } catch {
      setError(true);
    }
  }

  async function onStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/whistleblowing/status", {
        code: String(form.get("code") ?? ""),
        pin: String(form.get("pin") ?? ""),
      })) as WhistleblowingStatus;
      setStatus(result);
    } catch {
      setError(true);
      setStatus(null);
    }
  }

  return (
    <div>
      <p>{t("transparency.whistleblowingBody")}</p>
      <form onSubmit={onSubmit} className="inline-form">
        <label>
          {t("transparency.whistleblowingCategory")}
          <select name="category" defaultValue="other">
            {WHISTLEBLOWING_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(`transparency.whistleblowingCategories.${category}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("transparency.whistleblowingReport")}
          <textarea name="body" required minLength={10} rows={4} />
        </label>
        <label>
          {t("transparency.whistleblowingPin")}
          <input name="pin" required minLength={4} maxLength={12} autoComplete="off" />
        </label>
        <button className="button" type="submit">
          {t("transparency.whistleblowingSubmit")}
        </button>
      </form>
      {created ? (
        <p role="status">
          {t("transparency.whistleblowingCreated")} <strong>{created.code}</strong>{" "}
          {t("transparency.whistleblowingKeepCode")}
        </p>
      ) : null}
      <form onSubmit={onStatus} className="inline-form">
        <label>
          {t("transparency.whistleblowingCode")}
          <input name="code" required autoComplete="off" />
        </label>
        <label>
          {t("transparency.whistleblowingPin")}
          <input name="pin" required minLength={4} maxLength={12} autoComplete="off" />
        </label>
        <button className="button-secondary" type="submit">
          {t("transparency.whistleblowingCheckStatus")}
        </button>
      </form>
      {status ? (
        <p role="status">
          {t(`transparency.whistleblowingStatuses.${status.status}`)} ·{" "}
          {t("transparency.whistleblowingFeedbackDue")} {status.feedbackDueAt}
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("transparency.formError")}
        </p>
      ) : null}
    </div>
  );
}

export function AccessibilityFeedbackForm() {
  const t = useTranslations();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      await postJson("/api/public/accessibility-feedback", {
        pageUrl: String(form.get("pageUrl") ?? ""),
        description: String(form.get("description") ?? ""),
        contact: String(form.get("contact") ?? "") || undefined,
      });
      setSent(true);
      event.currentTarget.reset();
    } catch {
      setError(true);
    }
  }

  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>
        {t("accessibility.pageUrl")}
        <input name="pageUrl" required />
      </label>
      <label>
        {t("accessibility.description")}
        <textarea name="description" required minLength={3} rows={4} />
      </label>
      <label>
        {t("accessibility.contact")}
        <input name="contact" type="email" />
      </label>
      <button className="button" type="submit">
        {t("accessibility.submit")}
      </button>
      {sent ? (
        <p role="status">{t("accessibility.thanks")}</p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("accessibility.error")}
        </p>
      ) : null}
    </form>
  );
}

export function InformationRequestForm() {
  const t = useTranslations();
  const [created, setCreated] = useState<InformationRequestCreated | null>(null);
  const [status, setStatus] = useState<InformationRequestStatusResult | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/information-requests", {
        requesterName: String(form.get("requesterName") ?? ""),
        email: String(form.get("email") ?? ""),
        subject: String(form.get("subject") ?? ""),
        body: String(form.get("body") ?? ""),
      })) as InformationRequestCreated;
      setCreated(result);
      setStatus(null);
    } catch {
      setError(true);
    }
  }

  async function onStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/information-requests/status", {
        code: String(form.get("code") ?? ""),
        email: String(form.get("email") ?? ""),
      })) as InformationRequestStatusResult;
      setStatus(result);
    } catch {
      setError(true);
      setStatus(null);
    }
  }

  return (
    <div>
      <p>{t("transparency.ladaBody")}</p>
      <form onSubmit={onSubmit} className="inline-form">
        <label>
          {t("transparency.ladaName")}
          <input name="requesterName" required minLength={2} />
        </label>
        <label>
          {t("transparency.ladaEmail")}
          <input name="email" type="email" required />
        </label>
        <label>
          {t("transparency.ladaSubject")}
          <input name="subject" required minLength={3} />
        </label>
        <label>
          {t("transparency.ladaRequest")}
          <textarea name="body" required minLength={10} rows={4} />
        </label>
        <button className="button" type="submit">
          {t("transparency.ladaSubmit")}
        </button>
      </form>
      {created ? (
        <p role="status">
          {t("transparency.ladaCreated")} <strong>{created.code}</strong>{" "}
          {t("transparency.ladaKeepCode")}
        </p>
      ) : null}
      <form onSubmit={onStatus} className="inline-form">
        <label>
          {t("transparency.ladaCode")}
          <input name="code" required autoComplete="off" />
        </label>
        <label>
          {t("transparency.ladaEmail")}
          <input name="email" type="email" required />
        </label>
        <button className="button-secondary" type="submit">
          {t("transparency.ladaCheckStatus")}
        </button>
      </form>
      {status ? (
        <div role="status">
          <p>
            {t(`transparency.ladaStatuses.${status.status}`)} ·{" "}
            {t("transparency.ladaDeadline")} {status.legalDeadlineAt}
          </p>
          {status.answer ? <p>{status.answer}</p> : null}
        </div>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("transparency.formError")}
        </p>
      ) : null}
    </div>
  );
}
