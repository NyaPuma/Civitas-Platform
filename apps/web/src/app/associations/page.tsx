import { getTranslations } from "next-intl/server";
import { GrantApplicationForm } from "@/components/verticals-forms";
import { fetchAssociations } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AssociationsPage() {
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
  const associations = await fetchAssociations();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.associationsTitle")}</h1>
        <p>{t("verticals.associationsBody")}</p>
      </header>
      <section className="card" aria-labelledby="assoc-list">
        <h2 id="assoc-list">{t("verticals.associationsList")}</h2>
        {associations.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : associations.items.length === 0 ? (
          <p>{t("verticals.associationsEmpty")}</p>
        ) : (
          <ul className="record-list">
            {associations.items.map((a) => (
              <li key={a.id}>
                <strong>
                  {a.name} · {a.kind} · {a.parish}
                </strong>
                <p>{a.description}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="grant-title">
        <h2 id="grant-title">{t("verticals.grantTitle")}</h2>
        <GrantApplicationForm />
      </section>
    </main>
  );
}
