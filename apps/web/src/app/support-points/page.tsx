import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode, PublicSupportPoint } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { formatNumber } from "@/lib/format";
import { fetchPublicSupportPoints } from "@/lib/geospatial";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  shelter: "supportPoints.kinds.shelter",
  meeting_point: "supportPoints.kinds.meetingPoint",
  health_facility: "supportPoints.kinds.healthFacility",
  fire_station: "supportPoints.kinds.fireStation",
  police_station: "supportPoints.kinds.policeStation",
  other: "supportPoints.kinds.other",
};

const KIND_ORDER = [
  "shelter",
  "meeting_point",
  "health_facility",
  "fire_station",
  "police_station",
  "other",
];

export default async function SupportPointsPage() {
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
  const data = await fetchPublicSupportPoints();
  const grouped = new Map<string, PublicSupportPoint[]>();
  for (const point of data.items) {
    const list = grouped.get(point.kind) ?? [];
    list.push(point);
    grouped.set(point.kind, list);
  }
  const kinds = [...grouped.keys()].sort(
    (a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b),
  );

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.publicInformation")}</p>
          <h1>{t("supportPoints.title")}</h1>
          <p className="edition-subtitle">{t("supportPoints.publicBody")}</p>
          {session?.permissions.includes("support-points:read") ? (
            <p>
              <Link className="button ghost" href="/support-points/manage">
                {t("common.municipalAdministration")}
              </Link>
            </p>
          ) : null}
        </header>

        {data.items.length === 0 ? (
          <CivicEmptyState title={t("supportPoints.empty")} />
        ) : (
          kinds.map((kind) => {
            const labelKey = KIND_LABELS[kind];
            return (
              <section className="edition-block" key={kind}>
                <CivicSectionHeader title={labelKey ? t(labelKey) : kind} />
                <CivicRecordList>
                  {(grouped.get(kind) ?? []).map((point) => (
                    <CivicRecordRow
                      key={point.id}
                      title={point.name}
                      metadata={
                        <>
                          <span>
                            {t("supportPoints.pointMeta", {
                              address: point.address ?? "none",
                              capacity:
                                point.capacity !== null
                                  ? formatNumber(locale, point.capacity)
                                  : "none",
                            })}
                          </span>
                          <span>
                            {point.lat.toFixed(4)}, {point.lon.toFixed(4)}
                          </span>
                        </>
                      }
                    />
                  ))}
                </CivicRecordList>
              </section>
            );
          })
        )}
      </main>
      <CivicMarginRail
        label={t("supportPoints.railLabel")}
        entries={[
          {
            label: t("supportPoints.listed"),
            value: formatNumber(locale, data.items.length),
          },
          { label: t("dashboard.municipality"), value: tenant.name },
        ]}
      />
    </>
  );
}
