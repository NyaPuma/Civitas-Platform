import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { DegradedNote } from "@/components/degraded-note";
import { LicenceVerifyForm } from "@/components/licence-verify-form";
import { MobilityTransportBoard } from "@/components/mobility-transport-board";
import { MobilityWorksBoard } from "@/components/mobility-works-board";
import { PointMap } from "@/components/point-map";
import { basemapConfig } from "@/lib/env";
import { formatNumber } from "@/lib/format";
import { fetchPublicBarriers, fetchPublicGtfsStops } from "@/lib/geospatial";
import { domainLabel } from "@/lib/domain-labels";
import { mobilityTone } from "@/lib/mobility.ts";
import { fetchPublicSchoolRoutes, fetchPublicWorks } from "@/lib/operations";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function MobilityPage() {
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
  const session = await getSession();
  const [works, schoolRoutes, barriers, stops] = await Promise.all([
    fetchPublicWorks(),
    fetchPublicSchoolRoutes(),
    fetchPublicBarriers(),
    fetchPublicGtfsStops(),
  ]);
  const basemap = basemapConfig(undefined, tenant.basemapTilesUrl);

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.publicInformation")}</p>
          <h1>{t("mobility.title")}</h1>
          <p className="edition-subtitle">{t("mobility.body")}</p>
          {session?.permissions.includes("incidents:read") ? (
            <p>
              <Link className="button ghost" href="/mobility/manage">
                {t("mobility.manageLink")}
              </Link>
            </p>
          ) : null}
        </header>

        <section className="edition-block" aria-labelledby="mobility-transport">
          <CivicSectionHeader
            title={<span id="mobility-transport">{t("mobility.transportTitle")}</span>}
            description={t("mobility.transportBody")}
          />
          {stops.degraded ? <DegradedNote /> : null}
          {!stops.degraded && stops.items.length === 0 ? (
            <CivicEmptyState title={t("mobility.noTimetable")} />
          ) : (
            <MobilityTransportBoard
              initialStops={stops.items}
              initialDegraded={Boolean(stops.degraded)}
            />
          )}
        </section>

        <section className="edition-block" aria-labelledby="mobility-works">
          <CivicSectionHeader
            title={<span id="mobility-works">{t("mobility.worksTitle")}</span>}
            description={t("mobility.worksBody")}
          />
          {works.degraded ? (
            <DegradedNote />
          ) : (
            <MobilityWorksBoard works={works.items} />
          )}
        </section>

        <section className="edition-block" aria-labelledby="mobility-school">
          <CivicSectionHeader
            title={<span id="mobility-school">{t("mobility.schoolTitle")}</span>}
            description={t("mobility.schoolBody")}
          />
          {schoolRoutes.degraded ? (
            <DegradedNote />
          ) : schoolRoutes.items.length === 0 ? (
            <CivicEmptyState title={t("mobility.schoolEmpty")} />
          ) : (
            <CivicRecordList label={t("mobility.schoolTitle")}>
              {schoolRoutes.items.map((route) => (
                <CivicRecordRow
                  key={route.id}
                  title={route.label}
                  stamp={
                    <CivicStatusStamp
                      tone={route.accessible ? "success" : "neutral"}
                    >
                      {route.accessible
                        ? t("mobility.schoolAccessible")
                        : t("mobility.schoolNotAccessible")}
                    </CivicStatusStamp>
                  }
                  metadata={
                    <>
                      {route.stopsNote ? (
                        <span>
                          {t("mobility.schoolStops", { stops: route.stopsNote })}
                        </span>
                      ) : null}
                      {route.operatorLabel ? (
                        <span>
                          {t("mobility.schoolOperator", {
                            operator: route.operatorLabel,
                          })}
                        </span>
                      ) : null}
                    </>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>

        <section className="edition-block" aria-labelledby="mobility-barriers">
          <CivicSectionHeader
            title={<span id="mobility-barriers">{t("mobility.barriersTitle")}</span>}
            description={t("mobility.barriersBody")}
          />
          {barriers.degraded ? (
            <>
              <p className="degraded-note" role="alert">
                {t("mobility.barriersUnavailable")}
              </p>
              <DegradedNote />
            </>
          ) : barriers.items.length === 0 ? (
            <CivicEmptyState title={t("mobility.barriersEmpty")} />
          ) : (
            <>
              <PointMap
                basemap={basemap}
                label={t("mobility.barriersMapLabel")}
                points={barriers.items.map((barrier) => ({
                  lon: barrier.lon,
                  lat: barrier.lat,
                  label: barrier.label,
                }))}
              />
              <CivicRecordList label={t("mobility.barriersTitle")}>
                {barriers.items.map((barrier) => (
                  <CivicRecordRow
                    key={barrier.id}
                    title={barrier.label}
                    stamp={
                      <CivicStatusStamp tone={mobilityTone(barrier.status)}>
                        {domainLabel(t, "barrierStatus", barrier.status)}
                      </CivicStatusStamp>
                    }
                    metadata={
                      <>
                        <span>
                          {domainLabel(t, "barrierKind", barrier.kind)}
                        </span>
                        {barrier.parish ? <span>{barrier.parish}</span> : null}
                        <span>
                          <bdi dir="ltr">
                            {barrier.lat.toFixed(4)}, {barrier.lon.toFixed(4)}
                          </bdi>
                        </span>
                      </>
                    }
                  />
                ))}
              </CivicRecordList>
            </>
          )}
        </section>

        <section
          className="edition-block"
          aria-labelledby="mobility-licence-verify"
          id="licence-verify"
        >
          <CivicSectionHeader
            title={<span id="mobility-licence-verify">{t("mobility.licenceVerifyTitle")}</span>}
            description={t("mobility.licenceVerifyBody")}
          />
          <LicenceVerifyForm />
        </section>
      </main>
      <CivicMarginRail
        label={t("mobility.title")}
        entries={[
          {
            label: t("mobility.worksTitle"),
            value: formatNumber(locale, works.items.length),
          },
          {
            label: t("mobility.schoolTitle"),
            value: formatNumber(locale, schoolRoutes.items.length),
          },
          {
            label: t("mobility.barriersTitle"),
            value: formatNumber(locale, barriers.items.length),
          },
          { label: t("dashboard.municipality"), value: tenant.name },
        ]}
      />
    </>
  );
}
