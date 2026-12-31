import { getTranslations } from "next-intl/server";
import { ComplaintForm, CsatForm } from "@/components/servico-forms";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ComplaintsPage() {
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
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("servico.complaintsTitle")}</h1>
        <p>{t("servico.complaintsBody")}</p>
      </header>
      <section className="card">
        <ComplaintForm />
      </section>
      <section className="card" aria-labelledby="csat-heading">
        <h2 id="csat-heading">{t("servico.csatTitle")}</h2>
        <p>{t("servico.csatBody")}</p>
        <CsatForm />
      </section>
    </main>
  );
}
