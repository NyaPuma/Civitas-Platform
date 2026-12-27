import { getTranslations } from "next-intl/server";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { EventBoard } from "@/components/event-board";
import { fetchEvents, fetchPublicEvents } from "@/lib/content";
import { domainLabel } from "@/lib/domain-labels";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function EventsPage() {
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
  const [publicEvents, staffEventsResult] = await Promise.all([
    fetchPublicEvents(),
    session && token
      ? fetchEvents(token)
      : Promise.resolve({
          items: [],
          pagination: { total: 0, limit: 50, offset: 0, hasMore: false },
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
