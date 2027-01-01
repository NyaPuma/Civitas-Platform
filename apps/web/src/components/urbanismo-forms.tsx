"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  URBAN_LICENCE_KINDS,
  type UrbanLicenceCreated,
  type UrbanLicenceStatusResult,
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

export function UrbanLicenceForm() {
  const t = useTranslations();
  const [created, setCreated] = useState<UrbanLicenceCreated | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setCreated(
        (await postJson("/api/public/urban-licences", {
          applicantName: String(f.get("applicantName") ?? ""),
          applicantEmail: String(f.get("applicantEmail") ?? ""),
          kind: String(f.get("kind") ?? "licence"),
          worksDescription: String(f.get("worksDescription") ?? ""),
          address: String(f.get("address") ?? ""),
          parish: String(f.get("parish") ?? ""),
          estimatedCostCents: String(f.get("estimatedCost") ?? "")
            ? Math.round(Number(f.get("estimatedCost")) * 100)
            : undefined,
        })) as UrbanLicenceCreated,
      );
    } catch {
      setError(true);
    }
  }

  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("urbanismo.applicantName")}<input name="applicantName" required minLength={2} /></label>
      <label>{t("urbanismo.applicantEmail")}<input name="applicantEmail" type="email" required /></label>
      <label>{t("urbanismo.kind")}
        <select name="kind" defaultValue="licence">
          {URBAN_LICENCE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`urbanismo.kinds.${kind}`)}
            </option>
          ))}
        </select>
      </label>
      <label>{t("urbanismo.works")}<textarea name="worksDescription" required minLength={3} rows={4} /></label>
      <label>{t("urbanismo.address")}<input name="address" required /></label>
      <label>{t("urbanismo.parish")}<input name="parish" required /></label>
      <label>{t("urbanismo.estimatedCost")}<input name="estimatedCost" type="number" min="0" step="0.01" /></label>
      <button className="button" type="submit">{t("urbanismo.submit")}</button>
      {created ? (
        <p role="status">
          {t("urbanismo.created")} <strong>{created.code}</strong>{" "}
          {t("urbanismo.keepCode")}
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">{t("urbanismo.formError")}</p>
      ) : null}
    </form>
  );
}

export function UrbanLicenceTrackForm() {
  const t = useTranslations();
  const [status, setStatus] = useState<UrbanLicenceStatusResult | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setStatus(
        (await postJson("/api/public/urban-licences/status", {
          code: String(f.get("code") ?? ""),
          email: String(f.get("email") ?? ""),
        })) as UrbanLicenceStatusResult,
      );
    } catch {
      setError(true);
      setStatus(null);
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="inline-form">
        <label>{t("urbanismo.code")}<input name="code" required autoComplete="off" /></label>
        <label>{t("urbanismo.applicantEmail")}<input name="email" type="email" required /></label>
        <button className="button" type="submit">{t("urbanismo.track")}</button>
      </form>
      {status ? (
        <div>
          <p role="status">
            <strong>{status.code}</strong> · {t(`urbanismo.kinds.${status.kind}`)} ·{" "}
            {t(`urbanismo.statuses.${status.status}`)}
          </p>
          <p>
            {status.address}, {status.parish}
          </p>
          {status.decisionNote ? <p>{status.decisionNote}</p> : null}
          {status.paymentReference ? (
            <p>
              {t("urbanismo.feeReference")} <strong>{status.paymentReference}</strong>
            </p>
          ) : null}
          {status.inspections.length > 0 ? (
            <ul className="record-list">
              {status.inspections.map((i, index) => (
                <li key={index}>
                  {i.scheduledOn} · {i.kind} · {i.result}
                  {i.notes ? ` — ${i.notes}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">{t("urbanismo.formError")}</p>
      ) : null}
    </div>
  );
}
