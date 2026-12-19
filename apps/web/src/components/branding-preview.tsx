"use client";

import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import {
  readableInk,
  tenantBrandingDefaults,
  type TenantBranding,
} from "@civitas/contracts";
import { TenantLogo } from "@/components/tenant-logo";

const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** Draft fields are free text until they parse; preview the default instead of throwing. */
function draftColor(value: string, fallback: string): string {
  const normalized = value.trim().toLowerCase();
  return HEX_COLOR.test(normalized) ? normalized : fallback;
}

export interface PreviewStyleInput {
  accentColor: string;
  surfaceTint: string;
  fontKey: TenantBranding["fontKey"];
}

/**
 * `globals.css` resolves its aliases (`--accent`, `--bg`, `--font-ui`, ...) at
 * `:root` from the saved branding, so overriding only `--brand-*` would leave
 * the preview on the saved identity. Redeclare the whole alias block from the
 * draft on the preview wrapper; never on `:root`, which would repaint the page.
 */
export function previewStyle({
  accentColor,
  surfaceTint,
  fontKey,
}: PreviewStyleInput): CSSProperties {
  const accent = draftColor(accentColor, tenantBrandingDefaults.accentColor);
  const surface = draftColor(surfaceTint, tenantBrandingDefaults.surfaceTint);
  const ink = readableInk(accent);
  const brandFont = `var(--font-brand-${fontKey})`;
  return {
    "--brand-accent": accent,
    "--brand-surface": surface,
    "--brand-accent-ink": ink,
    "--brand-font": brandFont,
    "--accent": accent,
    "--accent-ink": ink,
    "--accent-hover": `color-mix(in srgb, ${accent} 82%, #000000)`,
    "--bg": surface,
    "--row-alt": `color-mix(in srgb, ${surface} 55%, #ffffff)`,
    "--font-ui": brandFont,
    "--font-display": brandFont,
  } as CSSProperties;
}

export interface BrandingPreviewProps extends PreviewStyleInput {
  tenantName: string;
  logoUrl: string | null;
  logoAlt: string;
}

/** The shipped component language (buttons, field, table, badges) under draft tokens. */
export function BrandingPreview({
  accentColor,
  surfaceTint,
  fontKey,
  tenantName,
  logoUrl,
  logoAlt,
}: BrandingPreviewProps) {
  const t = useTranslations();
  return (
    <section
      className="branding-preview"
      role="region"
      aria-labelledby="branding-preview-heading"
      style={previewStyle({ accentColor, surfaceTint, fontKey })}
    >
      <div className="app-identity">
        <TenantLogo logoUrl={logoUrl} logoAlt={logoAlt} />
        <span className="app-tenant-name">{tenantName}</span>
      </div>
      <h3 id="branding-preview-heading">{t("settings.brandPreview")}</h3>
      <p>{t("supportPoints.publicBody")}</p>
      <div className="row-form">
        <button type="button" className="button">
          {t("incidents.report")}
        </button>
        <button type="button" className="button ghost">
          {t("actions.publish")}
        </button>
      </div>
      <p>
        <a href="#branding-preview-heading">{t("nav.notices")}</a>
      </p>
      <label className="field">
        <span>{t("fields.name")}</span>
        <input type="text" value={tenantName} readOnly />
      </label>
      <div className="table-scroll">
        <table className="data-table">
          <caption>{t("resources.title")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("fields.kind")}</th>
              <th scope="col">{t("fields.status")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{t("supportPoints.kinds.shelter")}</td>
              <td>
                <span className="badge">{t("supportPoints.active")}</span>
              </td>
            </tr>
            <tr>
              <td>{t("supportPoints.kinds.fireStation")}</td>
              <td>
                <span className="badge status-out_of_service">
                  {t("supportPoints.inactive")}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="row-form">
        <span className="badge">{t("supportPoints.active")}</span>
        <span className="badge status-assigned">
          {t("supportPoints.inactive")}
        </span>
        <span className="badge status-out_of_service">
          {t("territorial.analysisStatus.failed")}
        </span>
      </div>
      <div className="row-form">
        <button type="button" className="button ghost">
          {t("actions.download")}
        </button>
      </div>
    </section>
  );
}
