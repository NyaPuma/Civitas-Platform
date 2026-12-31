import { getTranslations } from "next-intl/server";
import { AccessibilityFeedbackForm } from "@/components/rights-forms";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AccessibilityPage() {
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
        <h1>{t("accessibility.title")}</h1>
        <p>{t("accessibility.body")}</p>
      </header>
      <section className="card">
        <h2>{t("accessibility.commitmentTitle")}</h2>
        <p>{t("accessibility.commitmentBody")}</p>
        <p>{t("accessibility.statusBody")}</p>
      </section>
      <section className="card" aria-labelledby="feedback-heading">
        <h2 id="feedback-heading">{t("accessibility.feedbackTitle")}</h2>
        <p>{t("accessibility.feedbackBody")}</p>
        <AccessibilityFeedbackForm />
      </section>
    </main>
  );
}
