import { getTranslations } from "next-intl/server";
import { fetchWeatherWarnings } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function WeatherPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string }>;
}) {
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
  const { area } = await searchParams;
  const result = await fetchWeatherWarnings(area);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.weatherTitle")}</h1>
        <p>{t("protection.weatherBody")}</p>
      </header>
      <section className="card">
        <form method="get" action="/weather" className="inline-form">
          <label>
            {t("protection.weatherArea")}
            <input name="area" defaultValue={area ?? ""} />
          </label>
          <button className="button" type="submit">
            {t("search.submit")}
          </button>
        </form>
        {result.degraded ? (
          <p className="degraded-note" role="alert">
            {t("protection.weatherUnavailable")}
          </p>
        ) : result.items.length === 0 ? (
          <p>{t("protection.weatherEmpty")}</p>
        ) : (
          <ul className="record-list">
            {result.items.map((warning) => (
              <li key={`${warning.idAreaAviso}-${warning.startTime}-${warning.awarenessTypeName}`}>
                <strong>
                  {warning.idAreaAviso} · {warning.awarenessTypeName} · {warning.awarenessLevelName}
                </strong>
                <p>
                  {warning.startTime} → {warning.endTime}
                </p>
                {warning.text ? <p>{warning.text}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
