import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { ListAuditEventsResponse, LocaleCode } from "@civitas/contracts";
import { workerUrl } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { getAccessToken, getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

async function fetchAuditEvents(
  accessToken: string,
): Promise<ListAuditEventsResponse> {
  try {
    const response = await fetch(`${workerUrl()}/audit-events?limit=100`, {
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { items: [], nextCursor: null };
    return (await response.json()) as ListAuditEventsResponse;
  } catch {
    return { items: [], nextCursor: null };
  }
}

export default async function AuditPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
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
      <main className="shell narrow">
        <section className="card">
          <h1>{t("audit.title")}</h1>
          <p>{t("audit.adminOnly")}</p>
          <Link className="button ghost" href="/">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const audit = await fetchAuditEvents(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{t("audit.title")}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.dashboard")}
          </Link>
        </nav>
      </header>
      <section className="card" aria-labelledby="audit-heading">
        <div className="card-header">
          <div>
            <h2 id="audit-heading">{t("audit.eventsTitle")}</h2>
            <p className="muted">{t("audit.eventsBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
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
                    date: formatDateTime(locale, new Date(event.recordedAt), "UTC"),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
