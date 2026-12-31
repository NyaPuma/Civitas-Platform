import { getTranslations } from "next-intl/server";
import { PaymentStatusForm } from "@/components/servico-forms";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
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
        <h1>{t("servico.paymentsTitle")}</h1>
        <p>{t("servico.paymentsBody")}</p>
      </header>
      <section className="card">
        <PaymentStatusForm />
      </section>
    </main>
  );
}
