import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { StallLicenceVerifyForm } from "@/components/verticals-forms";
import { formatCurrency, formatNumber } from "@/lib/format";
import { fetchCommerceListings } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function CommercePage() {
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
  const listings = await fetchCommerceListings();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.commerceTitle")}</h1>
        <p>{t("verticals.commerceBody")}</p>
      </header>
      <section className="card" aria-labelledby="shops-list">
        <h2 id="shops-list">{t("verticals.shopsTitle")}</h2>
        {listings.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : listings.items.length === 0 ? (
          <p>{t("verticals.shopsEmpty")}</p>
        ) : (
          <ul className="record-list">
            {listings.items.map((s) => (
              <li key={s.id}>
                <strong>
                  {s.address} · {s.zone} · {formatNumber(locale, s.areaSquareMetres)} m²
                </strong>
                <p>
                  {s.description}
                  {s.rentCents !== null
                    ? ` · ${formatCurrency(locale, s.rentCents)}`
                    : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="licence-title">
        <h2 id="licence-title">{t("verticals.licenceTitle")}</h2>
        <StallLicenceVerifyForm />
      </section>
    </main>
  );
}
