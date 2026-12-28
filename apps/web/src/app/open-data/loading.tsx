import { getTranslations } from "next-intl/server";

export default async function OpenDataLoading() {
  const t = await getTranslations();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <section className="card" role="status" aria-live="polite">
        <p>{t("openData.loading")}</p>
      </section>
    </main>
  );
}
