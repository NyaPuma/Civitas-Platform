import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { fetchPublicEditorialArticle } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewsArticlePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  if (!tenant) {
    notFound();
  }
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  const article = await fetchPublicEditorialArticle(id);
  if (!article) {
    notFound();
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell narrow">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{article.title}</h1>
        <p className="muted">
          {formatDateTime(locale, new Date(article.publishAt), "UTC")}
        </p>
      </header>
      <article className="card">
        <p>{article.body}</p>
      </article>
      <Link className="button ghost" href="/news">
        {t("news.backToList")}
      </Link>
    </main>
  );
}
