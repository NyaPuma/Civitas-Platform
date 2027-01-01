import { getTranslations } from "next-intl/server";
import {
  UrbanLicenceForm,
  UrbanLicenceTrackForm,
} from "@/components/urbanismo-forms";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function LicensingPage() {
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
        <h1>{t("urbanismo.title")}</h1>
        <p>{t("urbanismo.body")}</p>
      </header>
      <section className="card" aria-labelledby="licence-new">
        <h2 id="licence-new">{t("urbanismo.newTitle")}</h2>
        <p>{t("urbanismo.newBody")}</p>
        <UrbanLicenceForm />
      </section>
      <section className="card" aria-labelledby="licence-track">
        <h2 id="licence-track">{t("urbanismo.trackTitle")}</h2>
        <UrbanLicenceTrackForm />
      </section>
    </main>
  );
}
