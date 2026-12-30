import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { RESOURCE_STATUSES, type LocaleCode } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicSummaryStrip } from "@/components/civic/civic-summary-strip";
import { LiveMap } from "@/components/live-map";
import { IncidentExplorer } from "@/components/incident-explorer";
import { OperationalFeed } from "@/components/operational-feed";
import { basemapConfig, realtimePort } from "@/lib/env";
import { formatNumber } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { fetchTerritorialAssessments } from "@/lib/geospatial";
import { fetchIncidents, fetchResources } from "@/lib/operations";
import { canWrite, getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** The feed lists the newest incidents; the summary figures count them all. */
const FEED_LIMIT = 20;

export default async function WorkspacePage() {
  const session = await getSession();
  if (!session) redirect("/login");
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
  const token = await getAccessToken();
  const incidents = token ? await fetchIncidents(token) : [];
  const resources = token ? await fetchResources(token) : [];
  const assessments = token
    ? await fetchTerritorialAssessments(token)
    : [];
  const openIncidents = incidents.filter(
    (incident) => incident.status !== "resolved",
  ).length;
  const pendingAssessments = assessments.filter(
    (assessment) =>
      assessment.analysisStatus === "queued" ||
      assessment.analysisStatus === "processing",
  ).length;

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenant.name}</h1>
        </header>

        <CivicSummaryStrip
          items={[
            {
              label: t("dashboard.activeIncidents"),
              value: formatNumber(locale, openIncidents),
              tone: openIncidents > 0 ? "warning" : "success",
            },
            {
              label: t("resources.title"),
              value: (
                <span className="civic-summary-breakdown">
                  {RESOURCE_STATUSES.map((status) => (
                    <span key={status}>
                      {formatNumber(
                        locale,
                        resources.filter(
                          (resource) => resource.status === status,
                        ).length,
                      )}{" "}
                      {domainLabel(t, "resourceStatus", status)}
                    </span>
                  ))}
                </span>
              ),
            },
            {
              label: t("dashboard.pendingAssessments"),
              value: formatNumber(locale, pendingAssessments),
              tone: pendingAssessments > 0 ? "info" : undefined,
            },
          ]}
        />

        <LiveMap basemap={basemapConfig(undefined, tenant.basemapTilesUrl)} realtimePort={realtimePort()} />

        <section
          className="card"
          id="operational-feed"
          aria-labelledby="operational-feed-heading"
        >
          <CivicSectionHeader
            title={
              <span id="operational-feed-heading">
                {t("dashboard.feedTitle")}
              </span>
            }
            description={`${session.displayName} · ${session.email}`}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          {token ? (
            <>
            <section className="card">
              <CivicSectionHeader
                title={t("protection.explorerTitle")}
                description={t("protection.body")}
              />
              <IncidentExplorer
                initialIncidents={incidents}
                realtimePort={realtimePort()}
              />
            </section>
            <OperationalFeed
              initialIncidents={incidents.slice(0, FEED_LIMIT)}
              realtimePort={realtimePort()}
              canWrite={canWrite(session)}
              basemap={basemapConfig(undefined, tenant.basemapTilesUrl)}
            />
            </>
          ) : (
            <p className="alert" role="alert">
              {t("errors.sessionExpired")}
            </p>
          )}
        </section>

        <section
          className="edition-block"
          id="record-links"
          aria-labelledby="record-links-heading"
        >
          <CivicSectionHeader
            title={
              <span id="record-links-heading">{t("dashboard.records")}</span>
            }
          />
          <ul className="quick-links">
            {[
              { href: "/resources", label: t("nav.resources") },
              { href: "/notices", label: t("nav.notices") },
              { href: "/documents", label: t("nav.documents") },
              { href: "/map", label: t("nav.map") },
              { href: "/territorial", label: t("nav.territorial") },
            ].map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <CivicMarginRail
        label={t("nav.workspace")}
        entries={[
          {
            label: t("dashboard.sections"),
            value: (
              <>
                <a href="#operational-feed">{t("dashboard.feedTitle")}</a>
                {" · "}
                <a href="#record-links">{t("dashboard.records")}</a>
              </>
            ),
          },
          {
            label: t("dashboard.incidentsAtLoad"),
            value: formatNumber(locale, incidents.length),
          },
          { label: t("dashboard.municipality"), value: tenant.name },
        ]}
      />
    </>
  );
}
