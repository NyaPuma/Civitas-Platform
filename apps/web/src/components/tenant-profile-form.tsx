"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { SUPPORTED_LOCALES, type TenantProfile } from "@civitas/contracts";

export interface TenantProfileFormProps {
  initialProfile: TenantProfile;
  canEdit: boolean;
}

export function TenantProfileForm({
  initialProfile,
  canEdit,
}: TenantProfileFormProps) {
  const t = useTranslations();
  const [profile, setProfile] = useState<TenantProfile>(initialProfile);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setMessage(null);
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const raw = String(data.get(name) ?? "").trim();
      return raw === "" ? null : raw;
    };
    try {
      const response = await fetch("/api/tenant/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          emergencyPhone: value("emergencyPhone"),
          email: value("email"),
          address: value("address"),
          website: value("website"),
          notes: value("notes"),
          defaultLocale: value("defaultLocale"),
          timeZone: value("timeZone") ?? undefined,
          basemapTilesUrl: value("basemapTilesUrl"),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("settings.profileSaveFailed"));
        return;
      }
      setProfile((await response.json()) as TenantProfile);
      setMessage(t("settings.profileSaved"));
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="form" onSubmit={save}>
      <div className="row-form">
        <label className="field grow">
          <span>{t("fields.emergencyPhone")}</span>
          <input
            name="emergencyPhone"
            defaultValue={profile.emergencyPhone ?? ""}
            maxLength={40}
            disabled={!canEdit}
          />
        </label>
        <label className="field grow">
          <span>{t("fields.publicEmail")}</span>
          <input
            name="email"
            type="email"
            defaultValue={profile.email ?? ""}
            maxLength={320}
            disabled={!canEdit}
          />
        </label>
      </div>
      <div className="row-form">
        <label className="field grow">
          <span>{t("fields.address")}</span>
          <input
            name="address"
            defaultValue={profile.address ?? ""}
            maxLength={300}
            disabled={!canEdit}
          />
        </label>
        <label className="field grow">
          <span>{t("fields.website")}</span>
          <input
            name="website"
            type="url"
            defaultValue={profile.website ?? ""}
            maxLength={300}
            disabled={!canEdit}
          />
        </label>
      </div>
      <label className="field">
        <span>{t("fields.internalNotes")}</span>
        <textarea
          name="notes"
          rows={3}
          defaultValue={profile.notes ?? ""}
          maxLength={2000}
          disabled={!canEdit}
        />
      </label>
      <label className="field">
        <span>{t("settings.timeZone")}</span>
        <input
          name="timeZone"
          defaultValue={profile.timeZone ?? "Europe/Lisbon"}
          disabled={!canEdit}
          maxLength={64}
        />
      </label>
      <label className="field">
        <span>{t("settings.basemapTilesUrl")}</span>
        <input
          name="basemapTilesUrl"
          type="url"
          placeholder="https://…/{z}/{x}/{y}.png"
          defaultValue={profile.basemapTilesUrl ?? ""}
          disabled={!canEdit}
          maxLength={500}
        />
      </label>
      <label className="field">
        <span>{t("settings.defaultLanguage")}</span>
        <select
          name="defaultLocale"
          defaultValue={profile.defaultLocale ?? ""}
          disabled={!canEdit}
        >
          <option value="">{t("common.browserDefault")}</option>
          {SUPPORTED_LOCALES.map((locale) => (
            <option key={locale.code} value={locale.code}>
              {locale.nativeName}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="muted">{message}</p> : null}
      {canEdit ? (
        <button className="button" type="submit" disabled={pending}>
          {pending ? t("actions.saving") : t("settings.saveProfile")}
        </button>
      ) : (
        <p className="muted">{t("settings.profileReadOnly")}</p>
      )}
    </form>
  );
}
