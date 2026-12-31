import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { HousingApplicationForm } from "@/components/verticals-forms";
import { formatCurrency } from "@/lib/format";
import { fetchHousingProperties } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function HousingPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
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
  const properties = await fetchHousingProperties();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.housingTitle")}</h1>
        <p>{t("verticals.housingBody")}</p>
      </header>
      <section className="card" aria-labelledby="housing-list">
        <h2 id="housing-list">{t("verticals.availableHomes")}</h2>
        {properties.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : properties.items.length === 0 ? (
          <p>{t("verticals.housingEmpty")}</p>
        ) : (
          <ul className="record-list">
            {properties.items.map((p) => (
              <li key={p.id}>
                <strong>
                  {p.reference} · {p.typology} ·{" "}
                  {formatCurrency(locale, p.monthlyRentCents)}
                </strong>
                <p>
                  {p.address}, {p.parish}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="housing-apply">
        <h2 id="housing-apply">{t("verticals.housingApplyTitle")}</h2>
        <HousingApplicationForm />
      </section>
    </main>
  );
}
