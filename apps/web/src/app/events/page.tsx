import { getTranslations } from "next-intl/server";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { EVENT_CATEGORIES } from "@civitas/contracts";
import { DegradedNote } from "@/components/degraded-note";
import { EventBoard } from "@/components/event-board";
import { fetchEvents, fetchPublicEvents } from "@/lib/content";
import { domainLabel } from "@/lib/domain-labels";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; parish?: string }>;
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
  const session = await getSession();
  const token = await getAccessToken();
  const { category, parish } = await searchParams;
  const activeCategory = (EVENT_CATEGORIES as readonly string[]).includes(category ?? "")
    ? category
    : undefined;
  const [publicEvents, staffEventsResult] = await Promise.all([
    fetchPublicEvents({ category: activeCategory, parish: parish || undefined }),
    session && token
      ? fetchEvents(token)
      : Promise.resolve({
          items: [],
          pagination: { total: 0, limit: 50, offset: 0, hasMore: false },
          degraded: false,
        }),
  ]);
  const staffEvents = staffEventsResult.items;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("events.title")}</h1>
      </header>
      <section className="card">
        <CivicSectionHeader
          title={t("events.boardTitle")}
          description={t("events.boardBody")}
          actions={
            session ? (
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            ) : undefined
          }
        />
        {publicEvents.degraded || staffEventsResult.degraded ? <DegradedNote /> : null}
        <form method="get" action="/events" className="inline-form">
          <label>
            {t("fields.category")}
            <select name="category" defaultValue={activeCategory ?? ""}>
              <option value="">—</option>
              {EVENT_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {domainLabel(t, "eventCategory", value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("subscriptions.parish")}
            <input name="parish" type="text" defaultValue={parish ?? ""} />
          </label>
          <button className="button" type="submit">
            {t("search.submit")}
          </button>
          <a
            className="button-secondary"
            href={`/api/public/events.ics${activeCategory || parish ? `?${new URLSearchParams({ ...(activeCategory ? { category: activeCategory } : {}), ...(parish ? { parish } : {}) })}` : ""}`}
          >
            iCal
          </a>
        </form>
        <EventBoard
          initialEvents={staffEvents}
          initialPagination={staffEventsResult.pagination}
          initialPublicEvents={publicEvents.items}
          canWrite={Boolean(
            session?.permissions.includes("content:write"),
          )}
          signedIn={Boolean(session && token)}
        />
      </section>
    </main>
  );
}
