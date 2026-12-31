import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { fetchTourismRoutes } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TourismPage() {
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
  const routes = await fetchTourismRoutes();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.tourismTitle")}</h1>
        <p>{t("verticals.tourismBody")}</p>
      </header>
      <section className="card">
        <p>{t("verticals.tourismPoiNote")}</p>
        {routes.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : routes.items.length === 0 ? (
          <p>{t("verticals.tourismEmpty")}</p>
        ) : (
          <ul className="record-list">
            {routes.items.map((r) => (
              <li key={r.id}>
                <strong>
                  {r.title} · {formatNumber(locale, r.distanceMetres)} m ·{" "}
                  {r.durationMinutes} min
                </strong>
                <p>
                  {r.description} · {r.parish}
                </p>
                <p>
                  <a href={`/api/public/tourism/routes/${r.id}/gpx`}>
                    {t("verticals.downloadGpx")}
                  </a>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
