import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { SuggestionForm } from "@/components/suggestion-form";
import { basemapConfig } from "@/lib/env";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function SuggestPage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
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
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("suggest.title")}</h1>
          <p className="muted">{t("suggest.body")}</p>
        </header>
        <section className="card" aria-label={t("suggest.title")}>
          <SuggestionForm basemap={basemapConfig(undefined, tenant.basemapTilesUrl)} />
        </section>
      </main>
      <CivicMarginRail
        label={t("suggest.railLabel")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          { label: t("suggest.moderationLabel"), value: t("suggest.moderationNote") },
          { label: t("suggest.privacyLabel"), value: t("suggest.privacyNote") },
        ]}
      />
    </>
  );
}
