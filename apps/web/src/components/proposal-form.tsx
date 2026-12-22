"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  PROPOSAL_CATEGORIES,
  publicProposalConfirmationSchema,
  type ProposalCategory,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import type { BasemapConfig } from "@/lib/env.ts";
import { PointPicker, type MapPoint } from "./point-picker";

export interface ProposalFormProps {
  cycleId: string;
  basemap: BasemapConfig | null;
}

/**
 * Anonymous proposal submission. Only the citizen's own text, a category and
 * an optional map point are sent; the API resolves the tenant from the host,
 * records the system actor and keeps the proposal private until staff publish
 * it. The honeypot is invisible to people.
 */
export function ProposalForm({ cycleId, basemap }: ProposalFormProps) {
  const t = useTranslations();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ProposalCategory | "">("");
  const [point, setPoint] = useState<MapPoint | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [pending, setPending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!category) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/public/proposals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cycleId,
          title: title.trim(),
          description: description.trim(),
          category,
          ...(point ? { geometry: point } : {}),
          ...(honeypot ? { honeypot } : {}),
        }),
      });
      if (response.status === 429) {
        setError(t("proposals.rateLimited"));
        return;
      }
      if (!response.ok) {
        setError(t("proposals.failed"));
        return;
      }
      const parsed = publicProposalConfirmationSchema.safeParse(
        await response.json().catch(() => null),
      );
      if (!parsed.success) {
        setError(t("proposals.failed"));
        return;
      }
      setReference(parsed.data.reference);
      setTitle("");
      setDescription("");
      setCategory("");
      setPoint(null);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{t("proposals.formTitle")}</h2>
      <p className="muted">{t("proposals.body")}</p>

      <PointPicker
        basemap={basemap}
        value={point}
        onChange={setPoint}
        ariaLabel={t("fields.location")}
      />

      <label className="field">
        <span>{t("fields.title")}</span>
        <input
          name="title"
          required
          minLength={5}
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <label className="field">
        <span>{t("proposals.descriptionLabel")}</span>
        <textarea
          name="description"
          required
          minLength={20}
          maxLength={10_000}
          rows={4}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>

      <label className="field">
        <span>{t("fields.category")}</span>
        <select
          name="category"
          required
          value={category}
          onChange={(event) =>
            setCategory(event.target.value as ProposalCategory | "")
          }
        >
          <option value="">{t("suggest.chooseCategory")}</option>
          {PROPOSAL_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {domainLabel(t, "proposalCategory", value)}
            </option>
          ))}
        </select>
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

      {reference ? (
        <div className="card report-receipt" role="status">
          <h2>{t("proposals.confirmationTitle")}</h2>
          <p>{t("proposals.confirmation", { reference })}</p>
        </div>
      ) : null}

      <button
        className="button"
        type="submit"
        disabled={
          pending || !title.trim() || !description.trim() || !category
        }
      >
        {pending ? t("proposals.submitting") : t("proposals.submit")}
      </button>
    </form>
  );
}
