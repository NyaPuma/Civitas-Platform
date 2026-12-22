import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type {
  AuditEvent,
  ListAuditEventsResponse,
  LocaleCode,
} from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { workerUrl } from "@/lib/env";
import { formatDateTime, formatNumber } from "@/lib/format";
import { collectPages, PAGE_LIMIT } from "@/lib/paging";
import { getAccessToken, getSession } from "@/lib/session";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

/** Every audit event, paged by cursor (bounded, see paging.ts). */
async function fetchAuditEvents(
  accessToken: string,
): Promise<ListAuditEventsResponse> {
  const items = await collectPages<AuditEvent>(async (cursor) => {
    const query = new URLSearchParams({ limit: String(PAGE_LIMIT) });
    if (cursor) query.set("cursor", cursor);
    try {
      const response = await fetch(`${workerUrl()}/audit-events?${query}`, {
        headers: { authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) return null;
      return (await response.json()) as ListAuditEventsResponse;
    } catch {
      return null;
    }
  });
  return { items, nextCursor: null };
}

export default async function AuditPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("audit.title")}</h1>
          <p>{t("audit.signInPrompt")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("admin:manage")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("audit.title")}</h1>
          <p>{t("audit.adminOnly")}</p>
          <Link className="button ghost" href="/workspace">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const audit = await fetchAuditEvents(token);
  const lastUpdate = audit.items.map((event) => event.recordedAt).sort().at(-1);
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{t("audit.title")}</h1>
        </header>
        <section className="card" aria-labelledby="audit-heading">
          <CivicSectionHeader
            title={
              <span id="audit-heading">{t("audit.eventsTitle")}</span>
            }
            description={t("audit.eventsBody")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          {audit.items.length === 0 ? (
            <p className="muted">{t("audit.empty")}</p>
          ) : (
            <ul className="feature-list">
              {audit.items.map((event) => (
                <li key={event.id} className="feature-item">
                  <span className="badge">{event.eventType}</span>
                  <span className="feature-props">
                    {t("audit.eventMeta", {
                      aggregateType: event.aggregateType,
                      aggregateId: event.aggregateId.slice(0, 8),
                      aggregateVersion: event.aggregateVersion,
                      actorId: event.actorId.slice(0, 8),
                    })}
                  </span>
                  <span className="muted">
                    {t("audit.recordedAt", {
                      date: formatDateTime(
                        locale,
                        new Date(event.recordedAt),
                        "UTC",
                      ),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <CivicMarginRail
        label={t("audit.title")}
        entries={[
          { label: t("fields.role"), value: domainLabel(t, "role", session.role) },
          {
            label: t("dashboard.records"),
            value: formatNumber(locale, audit.items.length),
          },
          {
            label: t("dashboard.lastUpdate"),
            value: lastUpdate
              ? t("common.utcDateTime", {
                  date: formatDateTime(locale, new Date(lastUpdate), "UTC"),
                })
              : "—",
          },
        ]}
      />
    </>
  );
}
