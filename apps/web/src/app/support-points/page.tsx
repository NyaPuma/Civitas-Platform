import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { PublicSupportPoint, LocaleCode } from "@civitas/contracts";
import { formatNumber } from "@/lib/format";
import { fetchPublicSupportPoints } from "@/lib/geospatial";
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
      <main className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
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
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.publicInformation")}</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.home")}
          </Link>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </nav>
      </header>
      <section className="card" aria-labelledby="support-heading">
        <h2 id="support-heading">{t("supportPoints.title")}</h2>
        <p className="muted">{t("supportPoints.publicBody")}</p>
        {data.items.length === 0 ? (
          <p className="muted">{t("supportPoints.empty")}</p>
        ) : (
          <div className="stack">
            {kinds.map((kind) => {
              const labelKey = KIND_LABELS[kind];
              return (
                <section key={kind} aria-labelledby={`kind-${kind}`}>
                  <h3 id={`kind-${kind}`}>{labelKey ? t(labelKey) : kind}</h3>
                  <ul className="resource-list">
                    {(grouped.get(kind) ?? []).map((point) => (
                      <li key={point.id} className="resource-item">
                        <div className="resource-main">
                          <strong>{point.name}</strong>
                          <span className="muted">
                            {t("supportPoints.pointMeta", {
                              address: point.address ?? "none",
                              capacity:
                                point.capacity !== null
                                  ? formatNumber(locale, point.capacity)
                                  : "none",
                            })}
                          </span>
                        </div>
                        <span className="muted">
                          {point.lat.toFixed(4)}, {point.lon.toFixed(4)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
