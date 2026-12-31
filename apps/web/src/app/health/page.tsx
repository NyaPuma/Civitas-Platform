import { getTranslations } from "next-intl/server";
import { CampaignRegisterForm } from "@/components/verticals-forms";
import {
  fetchHealthCampaigns,
  fetchPharmacyDutyToday,
} from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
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
  const [duty, campaigns] = await Promise.all([
    fetchPharmacyDutyToday(),
    fetchHealthCampaigns(),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.healthTitle")}</h1>
        <p>{t("verticals.healthBody")}</p>
      </header>
      <section className="card" aria-labelledby="duty-list">
        <h2 id="duty-list">{t("verticals.pharmacyDutyTitle")}</h2>
        {duty.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : duty.items.length === 0 ? (
          <p>{t("verticals.pharmacyDutyEmpty")}</p>
        ) : (
          <ul className="record-list">
            {duty.items.map((d) => (
              <li key={d.id}>
                <strong>{d.pharmacyName}</strong>
                <p>
                  {d.address}, {d.parish}
                  {d.phone ? ` · ${d.phone}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="campaigns-list">
        <h2 id="campaigns-list">{t("verticals.campaignsTitle")}</h2>
        {campaigns.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : campaigns.items.length === 0 ? (
          <p>{t("verticals.campaignsEmpty")}</p>
        ) : (
          <ul className="record-list">
            {campaigns.items.map((c) => (
              <li key={c.id}>
                <strong>{c.title}</strong>
                <p>
                  {c.description} · {c.location} · {c.startsAt}
                </p>
              </li>
            ))}
          </ul>
        )}
        <CampaignRegisterForm campaigns={campaigns.items} />
      </section>
    </main>
  );
}
