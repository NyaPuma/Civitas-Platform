import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import {
  fetchPublicDocuments,
  fetchPublicEditorialArticles,
  fetchPublicEvents,
  fetchPublicFaqs,
  fetchPublicJobPostings,
  fetchPublicNotices,
} from "@/lib/content";
import { fetchPublicRisks, fetchPublicSupportPoints } from "@/lib/geospatial";
import { MUNICIPAL_SERVICES } from "@/lib/municipal-services";
import {
  filterSearchHits,
  groupSearchHits,
  type SearchHit,
} from "@/lib/search";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function SearchPage({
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
  const { q = "" } = await searchParams;
  const query = q.trim();

  const [
    notices,
    events,
    editorial,
    jobs,
    documents,
    faqs,
    supportPoints,
    risks,
  ] = await Promise.all([
    fetchPublicNotices(),
    fetchPublicEvents(),
    fetchPublicEditorialArticles(),
    fetchPublicJobPostings(),
    fetchPublicDocuments(),
    fetchPublicFaqs(),
    fetchPublicSupportPoints(),
    fetchPublicRisks(),
  ]);

  const hits: SearchHit[] = [
    ...notices.items.map((item) => ({
      group: "notices",
      title: item.title,
      text: item.body,
      href: "/",
    })),
    ...events.items.map((item) => ({
      group: "events",
      title: item.title,
      text: `${item.body} ${item.placeLabel ?? ""} ${item.parish ?? ""}`,
      href: "/events",
    })),
    ...editorial.items.map((item) => ({
      group: "news",
      title: item.title,
      text: item.body,
      href: `/news/${item.id}`,
    })),
    ...jobs.items.map((item) => ({
      group: "careers",
      title: item.title,
      text: `${item.department} ${item.description}`,
      href: `/careers/${item.id}`,
    })),
    ...documents.items.map((item) => ({
      group: "documents",
      title: item.filename,
      text: item.category,
      href: "/documents",
    })),
    ...faqs.items.map((item) => ({
      group: "faq",
      title: item.question,
      text: item.answer,
      href: "/faq",
    })),
    ...supportPoints.items.map((item) => ({
      group: "supportPoints",
      title: item.name,
      text: `${item.kind} ${item.address ?? ""}`,
      href: "/support-points",
    })),
    ...risks.items.map((item) => ({
      group: "risks",
      title: item.name,
      text: `${item.category} ${item.mitigation ?? ""}`,
      href: "/risks",
    })),
    ...MUNICIPAL_SERVICES.map((service) => ({
      group: "services",
      title: t(service.titleKey),
      text: `${t(service.summaryKey)} ${service.slug}`,
      href: `/services/${service.slug}`,
    })),
  ];

  const results = query ? filterSearchHits(hits, query) : [];
  const grouped = groupSearchHits(results);
  const degraded =
    notices.degraded ||
    events.degraded ||
    editorial.degraded ||
    jobs.degraded ||
    documents.degraded ||
    faqs.degraded;

  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("search.title")}</h1>
        <p>{t("search.body")}</p>
      </header>
      <section className="card">
        <form method="get" action="/search" className="inline-form">
          <label>
            <span className="visually-hidden">{t("search.placeholder")}</span>
            <input name="q" type="search" defaultValue={query} placeholder={t("search.placeholder")} />
          </label>
          <button className="button" type="submit">
            {t("search.submit")}
          </button>
        </form>
        {degraded ? <DegradedNote /> : null}
        {query ? (
          <>
            <h2>{t("search.resultsFor", { query })}</h2>
            {grouped.length === 0 ? (
              <p>{t("search.empty", { query })}</p>
            ) : (
              grouped.map(([group, groupHits]) => (
                <section key={group}>
                  <h3>{t(`nav.${group}` as "nav.home")}</h3>
                  <ul className="record-list">
                    {groupHits.map((hit) => (
                      <li key={`${hit.href}-${hit.title}`}>
                        <Link href={hit.href}>{hit.title}</Link>
                        <p>{hit.text}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </>
        ) : null}
      </section>
    </main>
  );
}
