import { getTranslations } from "next-intl/server";
import { AlertSubscriptionForm } from "@/components/alert-subscription-form";
import { fetchPublicEvents } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import type { LocaleCode } from "@civitas/contracts";
import { getLocale } from "next-intl/server";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ParishPage({
  params,
}: {
  params: Promise<{ parish: string }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  const { parish } = await params;
  const decoded = decodeURIComponent(parish);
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
  const events = await fetchPublicEvents({ parish: decoded });
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{decoded}</h1>
        <p>{t("freguesia.detailBody")}</p>
      </header>
      <section className="card" aria-labelledby="parish-events">
        <h2 id="parish-events">{t("freguesia.eventsTitle")}</h2>
        {events.degraded ? (
          <p className="degraded-note" role="alert">
            {t("freguesia.unavailable")}
          </p>
        ) : events.items.length === 0 ? (
          <p>{t("freguesia.eventsEmpty")}</p>
        ) : (
          <ul className="record-list">
            {events.items.map((event) => (
              <li key={event.id}>
                <strong>{event.title}</strong>
                <p>
                  {formatDateTime(locale, new Date(event.startsAt))}
                  {event.placeLabel ? ` · ${event.placeLabel}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="parish-alerts">
        <h2 id="parish-alerts">{t("freguesia.alertsTitle")}</h2>
        <p>{t("freguesia.alertsBody")}</p>
        <AlertSubscriptionForm defaultParish={decoded} />
      </section>
    </main>
  );
}
