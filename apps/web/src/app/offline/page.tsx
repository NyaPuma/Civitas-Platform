import { getTranslations } from "next-intl/server";

export const dynamic = "force-static";

export default async function OfflinePage() {
  const t = await getTranslations();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <section className="card empty-state">
        <h1>{t("pwa.offlineTitle")}</h1>
        <p>{t("pwa.offlineBody")}</p>
      </section>
    </main>
  );
}
