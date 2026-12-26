import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { PublicTracking } from "@/components/public-tracking";
import { trackingCodeFromQuery } from "@/lib/incident-tracking";
import { fetchPublicIncidentTracking } from "@/lib/public-incidents";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TrackPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  const { code: rawCode } = await searchParams;
  const code = trackingCodeFromQuery(rawCode);

  if (!tenant) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }

  const result = code ? await fetchPublicIncidentTracking(code) : null;
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("suggest.trackLink")}</h1>
        </header>

        <section className="card" aria-labelledby="track-search-heading">
          <h2 id="track-search-heading">{t("suggest.trackLink")}</h2>
          <form className="stack" method="get" action="/track">
            <label className="field">
              <span>{t("incidents.trackingCode")}</span>
              <input
                name="code"
                defaultValue={code}
                required
                maxLength={100}
                dir="ltr"
                autoComplete="off"
              />
            </label>
            <button className="button" type="submit">
              {t("suggest.trackLink")}
            </button>
          </form>
        </section>

        {code && result?.status === "not_found" ? (
          <section className="card empty-state">
            <CivicEmptyState title={t("incidents.trackingNotFound")}>
              <Link className="button ghost" href="/suggest">
                {t("suggest.title")}
              </Link>
            </CivicEmptyState>
          </section>
        ) : null}

        {code && result?.status === "unavailable" ? (
          <section className="card empty-state">
            <CivicEmptyState title={t("errors.serviceUnavailable")}>
              <p>{t("errors.networkTryAgain")}</p>
            </CivicEmptyState>
          </section>
        ) : null}

        {result?.status === "ok" ? (
          <PublicTracking tracking={result.tracking} locale={locale} t={t} />
        ) : null}
      </main>
      <CivicMarginRail
        label={t("incidents.railLabel")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          ...(code
            ? [{ label: t("recordRail.reference"), value: code }]
            : []),
        ]}
      />
    </>
  );
}
