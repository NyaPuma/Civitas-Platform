import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode, NoticeSeverity, PublicNotice } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { DegradedNote } from "@/components/degraded-note";
import { LiveMap } from "@/components/live-map";
import type { CivicTone } from "@/lib/civic-status";
import { fetchPublicDocuments, fetchPublicNotices } from "@/lib/content";
import { basemapConfig, realtimePort } from "@/lib/env";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { fetchPublicTenantInfo } from "@/lib/identity";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const NOTICE_TONES: Record<NoticeSeverity, CivicTone> = {
  info: "info",
  warning: "warning",
  danger: "critical",
};

export default async function HomePage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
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
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("errors.serviceUnavailable")}</h1>
          <p>{t("errors.serviceSuspended")}</p>
        </section>
      </main>
    );
  }

  const [publicNotices, publicDocuments, tenantInfo] = await Promise.all([
    fetchPublicNotices(),
    fetchPublicDocuments(),
    fetchPublicTenantInfo(),
  ]);
  const noticeDate = (value: string) =>
    formatDateTime(locale, new Date(value), "UTC");
  const dateLine = (notice: PublicNotice) =>
    notice.publishedAt
      ? t("home.noticePublished", {
          date: noticeDate(notice.publishedAt),
          endsAt: notice.endsAt ? noticeDate(notice.endsAt) : "none",
        })
      : t("home.noticeFrom", {
          date: noticeDate(notice.startsAt),
          endsAt: notice.endsAt ? noticeDate(notice.endsAt) : "none",
        });
  // Signed-in staff keep their authenticated hint connection on the portal;
  // signed-out visitors use the anonymous host-scoped one.
  const session = await getSession();
  const [leadNotice, ...remainingNotices] = publicNotices.items;
  const otherNotices = remainingNotices.slice(0, 2);
  const recentDocuments = publicDocuments.items.slice(0, 4);
  const editionDate = new Date();
  const hasContacts = Boolean(
    tenantInfo?.emergencyPhone ||
      tenantInfo?.email ||
      tenantInfo?.website ||
      tenantInfo?.address,
  );

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("portal.frontLabel")}</p>
          <h1>{tenant.name}</h1>
        </header>

        {publicNotices.degraded || publicDocuments.degraded ? <DegradedNote /> : null}
        <LiveMap
          basemap={basemapConfig(undefined, tenant.basemapTilesUrl)}
          realtimePort={realtimePort()}
          anonymous={!session}
        />

        <section className="edition-block">
          <CivicSectionHeader
            title={t("home.publicNotices")}
            actions={
              publicNotices.items.length > 3 ? (
                <Link className="button ghost" href="/alerts">
                  {t("nav.alerts")} →
                </Link>
              ) : undefined
            }
          />
          {leadNotice ? (
            <article className="lead-record">
              <div className="record-heading">
                <h3 className="lead-title">{leadNotice.title}</h3>
                <CivicStatusStamp tone={NOTICE_TONES[leadNotice.severity]}>
                  {domainLabel(t, "noticeSeverity", leadNotice.severity)}
                </CivicStatusStamp>
              </div>
              <p className="lead-body">{leadNotice.body}</p>
              <p className="record-byline">
                <span>{tenant.name}</span>
                <span>{dateLine(leadNotice)}</span>
              </p>
            </article>
          ) : null}
          {otherNotices.length > 0 ? (
            <ul className="article-list">
              {otherNotices.map((notice) => (
                <li key={notice.id}>
                  <article className="ruled-article">
                    <div className="record-heading">
                      <h3>{notice.title}</h3>
                      <CivicStatusStamp tone={NOTICE_TONES[notice.severity]}>
                        {domainLabel(t, "noticeSeverity", notice.severity)}
                      </CivicStatusStamp>
                    </div>
                    <p>{notice.body}</p>
                    <p className="record-byline">
                      <span>{tenant.name}</span>
                      <span>{dateLine(notice)}</span>
                    </p>
                  </article>
                </li>
              ))}
            </ul>
          ) : null}
          {leadNotice ? null : (
            <p className="muted">{t("home.noPublicNotices")}</p>
          )}
        </section>

        <section className="edition-block">
          <CivicSectionHeader
            title={t("home.publicDocuments")}
            actions={
              publicDocuments.items.length > 4 ? (
                <Link className="button ghost" href="/documents">
                  {t("nav.documents")} →
                </Link>
              ) : undefined
            }
          />
          {recentDocuments.length === 0 ? (
            <p className="muted">{t("home.noPublicDocuments")}</p>
          ) : (
            <CivicRecordList>
              {recentDocuments.map((document) => (
                <CivicRecordRow
                  key={document.id}
                  title={document.title}
                  stamp={
                    <CivicStatusStamp tone="neutral">
                      {domainLabel(t, "documentCategory", document.category)}
                    </CivicStatusStamp>
                  }
                  metadata={document.filename}
                  actions={
                    <a className="button ghost" href={document.url}>
                      {t("home.download")}
                    </a>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>

        <section className="edition-block">
          <CivicSectionHeader
            title={t("portal.supportTitle")}
            description={t("supportPoints.publicBody")}
          />
          {hasContacts ? (
            <dl className="support-contacts">
              {tenantInfo?.emergencyPhone ? (
                <div>
                  <dt>{t("fields.emergencyPhone")}</dt>
                  <dd>
                    <a href={`tel:${tenantInfo.emergencyPhone}`}>
                      <bdi dir="ltr">{tenantInfo.emergencyPhone}</bdi>
                    </a>
                  </dd>
                </div>
              ) : null}
              {tenantInfo?.email ? (
                <div>
                  <dt>{t("fields.publicEmail")}</dt>
                  <dd>
                    <a href={`mailto:${tenantInfo.email}`}>
                      <bdi dir="ltr">{tenantInfo.email}</bdi>
                    </a>
                  </dd>
                </div>
              ) : null}
              {tenantInfo?.website ? (
                <div>
                  <dt>{t("fields.website")}</dt>
                  <dd>
                    <a href={tenantInfo.website}>
                      <bdi dir="ltr">{tenantInfo.website}</bdi>
                    </a>
                  </dd>
                </div>
              ) : null}
              {tenantInfo?.address ? (
                <div>
                  <dt>{t("fields.address")}</dt>
                  <dd>{tenantInfo.address}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="muted">{t("portal.noContacts")}</p>
          )}
          <p className="edition-links">
            <Link href="/support-points">{t("supportPoints.title")}</Link>
            <Link href="/risks">{t("risks.catalogueTitle")}</Link>
          </p>
        </section>
      </main>
      <CivicMarginRail
        label={t("portal.railLabel")}
        entries={[
          {
            label: t("portal.editionDate"),
            value: (
              <time dateTime={editionDate.toISOString()}>
                {formatDate(locale, editionDate)}
              </time>
            ),
          },
          { label: t("portal.issuingAuthority"), value: tenant.name },
          {
            label: t("portal.references"),
            value: formatNumber(
              locale,
              publicNotices.items.length + publicDocuments.items.length,
            ),
          },
        ]}
      />
    </>
  );
}
