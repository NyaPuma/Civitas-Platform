import { getTranslations } from "next-intl/server";
import { fetchPublicEvents } from "@/lib/content";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ParishesPage() {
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
  const events = await fetchPublicEvents();
  const parishes = events.degraded
    ? []
    : [
        ...new Set(
          events.items
            .map((e) => e.parish)
            .filter((p): p is string => Boolean(p)),
        ),
      ].sort();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("freguesia.title")}</h1>
        <p>{t("freguesia.body")}</p>
      </header>
      <section className="card">
        {events.degraded ? (
          <p className="degraded-note" role="alert">
            {t("freguesia.unavailable")}
          </p>
        ) : parishes.length === 0 ? (
          <p>{t("freguesia.empty")}</p>
        ) : (
          <ul className="record-list">
            {parishes.map((parish) => (
              <li key={parish}>
                <a href={`/freguesias/${encodeURIComponent(parish)}`}>{parish}</a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
