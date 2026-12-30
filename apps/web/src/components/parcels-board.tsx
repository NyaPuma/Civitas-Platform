"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  PARCEL_CONSERVATION_STATUSES,
  PARCEL_OWNER_TYPES,
  type LandParcel,
} from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { useLocale } from "next-intl";
import type { LocaleCode } from "@civitas/contracts";

export function ParcelsBoard({
  initialParcels,
  canWrite,
}: {
  initialParcels: LandParcel[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [parcels, setParcels] = useState(initialParcels);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/land-parcels?limit=100", { cache: "no-store" });
    if (response.ok) setParcels(((await response.json()) as { items: LandParcel[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    let geometry: unknown;
    try {
      geometry = JSON.parse(String(form.get("geometry") ?? ""));
    } catch {
      setError(true);
      return;
    }
    const response = await fetch("/api/land-parcels", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        label: String(form.get("label") ?? ""),
        parish: String(form.get("parish") ?? "") || undefined,
        ownerType: String(form.get("ownerType") ?? "municipal"),
        encumbrances: String(form.get("encumbrances") ?? "") || undefined,
        leaseNote: String(form.get("leaseNote") ?? "") || undefined,
        conservationStatus: String(form.get("conservationStatus") ?? "unknown"),
        geometry,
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
      {parcels.length === 0 ? <p>{t("territory.parcelsEmpty")}</p> : null}
      <ul className="record-list">
        {parcels.map((parcel) => (
          <li key={parcel.id}>
            <strong>{parcel.label}</strong> — {parcel.ownerType}
            <p>
              {t("territory.parcelsArea")}: {formatNumber(locale, Math.round(parcel.areaSquareMetres))} m² ·{" "}
              {t("territory.parcelsConservation")}: {parcel.conservationStatus}
              {parcel.parish ? ` · ${parcel.parish}` : ""}
            </p>
            {parcel.encumbrances ? <p>{parcel.encumbrances}</p> : null}
            {parcel.leaseNote ? <p>{parcel.leaseNote}</p> : null}
          </li>
        ))}
      </ul>
      {canWrite ? (
        <form onSubmit={onCreate} className="stack">
          <label>{t("territory.parcelsLabel")}<input name="label" required minLength={2} /></label>
          <label>{t("territory.parcelsParish")}<input name="parish" /></label>
          <label>
            {t("territory.parcelsOwner")}
            <select name="ownerType" defaultValue="municipal">
              {PARCEL_OWNER_TYPES.map((ownerType) => (
                <option key={ownerType} value={ownerType}>{ownerType}</option>
              ))}
            </select>
          </label>
          <label>
            {t("territory.parcelsConservation")}
            <select name="conservationStatus" defaultValue="unknown">
              {PARCEL_CONSERVATION_STATUSES.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label>{t("territory.parcelsGeometry")}<textarea name="geometry" rows={4} required dir="ltr" /></label>
          <button className="button" type="submit">{t("territory.parcelsCreate")}</button>
        </form>
      ) : null}
    </div>
  );
}
