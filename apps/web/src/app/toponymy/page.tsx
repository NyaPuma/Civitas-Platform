import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { ToponymyBoard } from "@/components/toponymy-board";
import { fetchPublicToponyms, fetchToponyms } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ToponymyPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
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
  const { q } = await searchParams;
  const session = await getSession();
  const token = await getAccessToken();
  const canWrite = Boolean(session?.permissions.includes("layers:write"));
  const [publicToponyms, staffToponyms] = await Promise.all([
    fetchPublicToponyms(q),
    session && token && canWrite
      ? fetchToponyms(token)
      : Promise.resolve({ items: [], degraded: false }),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("territory.toponymyTitle")}</h1>
        <p>{t("territory.toponymyBody")}</p>
      </header>
      <section className="card">
        <form method="get" action="/toponymy" className="inline-form">
          <label>
            {t("territory.toponymySearch")}
            <input name="q" type="search" defaultValue={q ?? ""} />
          </label>
          <button className="button" type="submit">
            {t("search.submit")}
          </button>
        </form>
        {publicToponyms.degraded || staffToponyms.degraded ? <DegradedNote /> : null}
        {session && token && canWrite ? (
          <ToponymyBoard initialToponyms={staffToponyms.items} canWrite={canWrite} />
        ) : publicToponyms.items.length === 0 ? (
          <p>{t("territory.toponymyEmpty")}</p>
        ) : (
          <ul className="record-list">
            {publicToponyms.items.map((toponym) => (
              <li key={toponym.id}>
                <strong>{toponym.streetName}</strong> — {toponym.parish}
                {toponym.postalCode ? (
                  <>
                    {" "}· <bdi dir="ltr">{toponym.postalCode}</bdi>
                  </>
                ) : null}
                {toponym.previousNames.length ? (
                  <p>
                    {t("territory.toponymyPrevious")}: {toponym.previousNames.join(", ")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
