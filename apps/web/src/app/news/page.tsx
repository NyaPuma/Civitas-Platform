import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { DegradedNote } from "@/components/degraded-note";
import { fetchPublicEditorialArticles } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function NewsPage() {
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
  const result = await fetchPublicEditorialArticles();
  const articles = result.items;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("news.title")}</h1>
        {result.degraded ? <DegradedNote /> : null}
        <p>{t("news.body")}</p>
      </header>
      <section className="card">
        {articles.length === 0 ? (
          <CivicEmptyState title={t("news.emptyTitle")}>
            <p>{t("news.emptyBody")}</p>
          </CivicEmptyState>
        ) : (
          <ul className="notice-list">
            {articles.map((article) => (
              <li key={article.id} className="notice">
                <div className="incident-main">
                  <strong>{article.title}</strong>
                  <span className="muted">
                    {formatDateTime(
                      locale,
                      new Date(article.publishAt),
                      "UTC",
                    )}
                  </span>
                </div>
                <p>{article.body}</p>
                <Link
                  className="button ghost"
                  href={`/news/${article.id}`}
                >
                  {t("news.readMore")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
