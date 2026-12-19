import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import { realtimePort } from "@/lib/env";
import { fetchIncidents } from "@/lib/operations";
import { fetchPublicDocuments, fetchPublicNotices } from "@/lib/content";
import { fetchPublicTenantInfo } from "@/lib/identity";
import { canWrite, getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { OperationalFeed } from "@/components/operational-feed";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main className="shell">
        <section className="card empty-state">
          <p className="eyebrow">Civitas</p>
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("home.unknownMunicipalityHint")}</p>
        </section>
      </main>
    );
  }
  if (tenant.status !== "active") {
    return (
      <main className="shell">
        <section className="card empty-state">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("errors.serviceUnavailable")}</h1>
          <p>{t("errors.serviceSuspended")}</p>
        </section>
      </main>
    );
  }

  const session = await getSession();
  const token = await getAccessToken();
  const incidents = session && token ? await fetchIncidents(token) : [];
  const publicNotices = await fetchPublicNotices();
  const publicDocuments = await fetchPublicDocuments();
  const tenantInfo = await fetchPublicTenantInfo();
  const noticeDate = (value: string) =>
    formatDateTime(locale, new Date(value), "UTC");

  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenant.name}</h1>
          {tenantInfo?.emergencyPhone || tenantInfo?.email ? (
            <p className="muted">
              {tenantInfo.emergencyPhone
                ? t("home.emergency", { phone: tenantInfo.emergencyPhone })
                : ""}
              {tenantInfo.emergencyPhone && tenantInfo.email ? " · " : ""}
              {tenantInfo.email ?? ""}
            </p>
          ) : null}
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/support-points">
            {t("nav.supportPoints")}
          </Link>
          <Link className="button ghost" href="/risks">
            {t("nav.risks")}
          </Link>
          {session ? (
            <>
              <Link className="button ghost" href="/map">
                {t("nav.operationalMap")}
              </Link>
              {session.permissions.includes("territorial:read") ? (
                <Link className="button ghost" href="/territorial">
                  {t("nav.territorial")}
                </Link>
              ) : null}
              <Link className="button ghost" href="/resources">
                {t("nav.resources")}
              </Link>
              <Link className="button ghost" href="/notices">
                {t("nav.notices")}
              </Link>
              <Link className="button ghost" href="/documents">
                {t("nav.documents")}
              </Link>
              {session.permissions.includes("support-points:read") ? (
                <Link className="button ghost" href="/support-points/manage">
                  {t("nav.supportPoints")}
                </Link>
              ) : null}
              {session.permissions.includes("admin:manage") ? (
                <Link className="button ghost" href="/team">
                  {t("nav.team")}
                </Link>
              ) : null}
              {session.permissions.includes("admin:manage") ? (
                <>
                  <Link className="button ghost" href="/settings">
                    {t("nav.settings")}
                  </Link>
                  <Link className="button ghost" href="/audit">
                    {t("nav.audit")}
                  </Link>
                </>
              ) : null}
              {session.platformAdmin ? (
                <Link className="button ghost" href="/platform">
                  {t("nav.platform")}
                </Link>
              ) : null}
              <form action="/api/auth/logout" method="post">
                <button className="button ghost" type="submit">
                  {t("common.signOut")}
                </button>
              </form>
            </>
          ) : (
            <Link className="button" href="/login">
              {t("common.signIn")}
            </Link>
          )}
        </nav>
      </header>

      <section className="card" aria-labelledby="notices-heading">
        <h2 id="notices-heading">{t("home.publicNotices")}</h2>
        {publicNotices.items.length === 0 ? (
          <p className="muted">{t("home.noPublicNotices")}</p>
        ) : (
          <ul className="notice-list">
            {publicNotices.items.map((notice) => (
              <li key={notice.id} className="notice">
                <div className="incident-main">
                  <span className={`severity severity-${notice.severity}`}>
                    {notice.severity}
                  </span>
                  <strong>{notice.title}</strong>
                </div>
                <p>{notice.body}</p>
                <span className="muted">
                  {notice.publishedAt
                    ? t("home.noticePublished", {
                        date: noticeDate(notice.publishedAt),
                      })
                    : t("home.noticeFrom", {
                        date: noticeDate(notice.startsAt),
                      })}
                  {notice.endsAt
                    ? ` · ${t("home.noticeUntil", {
                        date: noticeDate(notice.endsAt),
                      })}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="public-documents-heading">
        <h2 id="public-documents-heading">{t("home.publicDocuments")}</h2>
        {publicDocuments.items.length === 0 ? (
          <p className="muted">{t("home.noPublicDocuments")}</p>
        ) : (
          <ul className="resource-list">
            {publicDocuments.items.map((document) => (
              <li key={document.id} className="resource-item">
                <div className="resource-main">
                  <span className="badge">{document.category}</span>
                  <strong>{document.title}</strong>
                  <span className="muted">{document.filename}</span>
                </div>
                <a className="button ghost" href={document.url}>
                  {t("home.download")}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {session ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2>{t("dashboard.feedTitle")}</h2>
              <p className="muted">
                {session.displayName} · {session.email}
              </p>
            </div>
            <span className="badge">{session.role.replace("_", " ")}</span>
          </div>
          <OperationalFeed
            initialIncidents={incidents}
            realtimePort={realtimePort()}
            canWrite={canWrite(session)}
          />
        </section>
      ) : (
        <section className="card">
          <h2>{t("home.staffArea")}</h2>
          <p>{t("home.staffAreaBody")}</p>
        </section>
      )}
    </main>
  );
}
