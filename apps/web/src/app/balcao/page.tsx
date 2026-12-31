import { getTranslations } from "next-intl/server";
import {
  RequestTrackingForm,
  ServiceRequestForm,
} from "@/components/servico-forms";
import { fetchPublicServiceForms } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function BalcaoPage() {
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
  const forms = await fetchPublicServiceForms();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("servico.title")}</h1>
        <p>{t("servico.body")}</p>
      </header>
      <section className="card" aria-labelledby="balcao-new">
        <h2 id="balcao-new">{t("servico.newRequestTitle")}</h2>
        {forms.degraded ? (
          <p className="degraded-note" role="alert">
            {t("servico.formsUnavailable")}
          </p>
        ) : (
          <ServiceRequestForm forms={forms.items} />
        )}
      </section>
      <section className="card" aria-labelledby="balcao-track">
        <h2 id="balcao-track">{t("servico.trackTitle")}</h2>
        <p>{t("servico.trackBody")}</p>
        <RequestTrackingForm />
      </section>
    </main>
  );
}
