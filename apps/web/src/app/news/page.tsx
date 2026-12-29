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
      <section>
        {articles.length === 0 ? (
          <CivicEmptyState title={t("news.emptyTitle")}>
            <p>{t("news.emptyBody")}</p>
          </CivicEmptyState>
        ) : (
          <ul className="civic-clean-list">
            {articles.map((article) => (
              <li key={article.id} className="civic-entry-row">
                <div className="civic-entry-body">
                  <div className="civic-entry-title-row">
                    <Link
                      className="civic-entry-title"
                      href={`/news/${article.id}`}
                    >
                      {article.title}
                    </Link>
                  </div>
                  <p className="muted">
                    {formatDateTime(
                      locale,
                      new Date(article.publishAt),
                      "UTC",
                    )}
                  </p>
                  <p>{article.body}</p>
                </div>
                <div className="civic-entry-actions">
                  <Link
                    className="button ghost"
                    href={`/news/${article.id}`}
                  >
                    {t("news.readMore")}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
