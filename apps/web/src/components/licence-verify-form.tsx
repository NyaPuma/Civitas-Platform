"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { LocaleCode, PublicSpaceLicence } from "@civitas/contracts";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { formatDate } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { mobilityTone } from "@/lib/mobility.ts";

type VerifyState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "found"; licence: PublicSpaceLicence }
  | { kind: "notFound" }
  | { kind: "degraded" };

export function LicenceVerifyForm() {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [code, setCode] = useState("");
  const [state, setState] = useState<VerifyState>({ kind: "idle" });

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    setState({ kind: "loading" });
    try {
      const response = await fetch(
        `/api/public/mobility/space-licences/${encodeURIComponent(trimmed)}`,
        { cache: "no-store", signal: AbortSignal.timeout(8_000) },
      );
      if (response.status === 404) {
        setState({ kind: "notFound" });
        return;
      }
      if (!response.ok) throw new Error(`request failed: ${response.status}`);
      const licence = (await response.json()) as PublicSpaceLicence;
      setState({ kind: "found", licence });
    } catch {
      setState({ kind: "degraded" });
    }
  }

  return (
    <div>
      <form className="inline-form" onSubmit={verify}>
        <label>
          {t("mobility.licenceCodeLabel")}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoComplete="off"
          />
        </label>
        <button className="button" type="submit" disabled={state.kind === "loading"}>
          {t("mobility.licenceVerifyAction")}
        </button>
      </form>
      <div aria-live="polite">
        {state.kind === "notFound" ? (
          <p className="degraded-note" role="alert">
            {t("mobility.licenceNotFound")}
          </p>
        ) : null}
        {state.kind === "degraded" ? (
          <p className="degraded-note" role="alert">
            {t("errors.serviceUnavailable")}
          </p>
        ) : null}
        {state.kind === "found" ? (
          <p>
            <strong>{state.licence.code}</strong> ·{" "}
            {domainLabel(t, "spaceLicenceKind", state.licence.kind)} ·{" "}
            {t("mobility.licenceLocation", {
              location: state.licence.locationLabel,
            })}{" "}
            ·{" "}
            {t("mobility.licenceValid", {
              from: formatDate(
                locale,
                new Date(`${state.licence.validFrom}T00:00:00Z`),
              ),
              to: formatDate(
                locale,
                new Date(`${state.licence.validTo}T00:00:00Z`),
              ),
            })}{" "}
            <CivicStatusStamp tone={mobilityTone(state.licence.status)}>
              {domainLabel(t, "spaceLicenceStatus", state.licence.status)}
            </CivicStatusStamp>
          </p>
        ) : null}
      </div>
    </div>
  );
}
