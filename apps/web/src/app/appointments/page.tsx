import { getTranslations } from "next-intl/server";
import { AppointmentBookingForm } from "@/components/servico-forms";
import { fetchPublicAppointmentServices } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AppointmentsPage() {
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
  const services = await fetchPublicAppointmentServices();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("servico.appointmentsTitle")}</h1>
        <p>{t("servico.appointmentsBody")}</p>
      </header>
      <section className="card">
        {services.degraded ? (
          <p className="degraded-note" role="alert">
            {t("servico.formsUnavailable")}
          </p>
        ) : (
          <AppointmentBookingForm services={services.items} />
        )}
      </section>
    </main>
  );
}
