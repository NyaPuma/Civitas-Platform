import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function OpenDataDatasetNotFound() {
  const t = await getTranslations();
  return (
    <main id="main-content" tabIndex={-1} className="shell narrow">
      <section className="card empty-state">
        <h1>{t("openData.notFoundTitle")}</h1>
        <p>{t("openData.notFoundBody")}</p>
        <Link className="button ghost" href="/open-data">
          {t("openData.backToCatalogue")}
        </Link>
      </section>
    </main>
  );
}
