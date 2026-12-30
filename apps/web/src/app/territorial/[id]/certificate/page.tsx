import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { PrintButton } from "@/components/print-button";
import { fetchTerritorialAssessment } from "@/lib/geospatial";
import { formatDateTime } from "@/lib/format";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function LocationPlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("territory.certificateTitle")}</h1>
          <p>{t("errors.serviceUnavailable")}</p>
        </section>
      </main>
    );
  }
  const assessment = await fetchTerritorialAssessment(token, id);
  if (!assessment) notFound();
  const analysis = assessment.analysis;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <p>
        <Link href="/territorial">{t("territory.certificateTitle")}</Link>
      </p>
      <section className="card certificate">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("territory.certificateTitle")}</h1>
        <p>{t("territory.certificateBody")}</p>
        <dl>
          <dt>{assessment.reference}</dt>
          <dd>{assessment.title}</dd>
          <dt>{t("fields.status")}</dt>
          <dd>{assessment.status}</dd>
          <dt>{t("fields.startsAt")}</dt>
          <dd>{formatDateTime(locale, new Date(assessment.createdAt))}</dd>
          {assessment.centroid ? (
            <>
              <dt>Centroide (EPSG:3763)</dt>
              <dd>
                <bdi dir="ltr">
                  {assessment.centroid.easting.toFixed(1)},{" "}
                  {assessment.centroid.northing.toFixed(1)}
                </bdi>
              </dd>
            </>
          ) : null}
        </dl>
        <h2>{t("territory.intersections")}</h2>
        {analysis && analysis.layerIntersections.length > 0 ? (
          <ul className="record-list">
            {analysis.layerIntersections.map((item, index) => (
              <li key={`${item.featureId}-${index}`}>
                <strong>{item.layerName}</strong>
                {item.label ? ` — ${item.label}` : ""} ·{" "}
                {item.areaM2.toFixed(0)} m² ({item.percent.toFixed(1)}%)
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("territory.noIntersections")}</p>
        )}
        <h2>{t("territory.riskIntersections")}</h2>
        {analysis && analysis.riskIntersections.length > 0 ? (
          <ul className="record-list">
            {analysis.riskIntersections.map((item, index) => (
              <li key={`${item.riskId}-${index}`}>
                <strong>{item.name}</strong> — {item.riskLevel} ·{" "}
                {item.areaM2.toFixed(0)} m² ({item.percent.toFixed(1)}%)
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("territory.noIntersections")}</p>
        )}
        <PrintButton label={t("edicts.print")} />
      </section>
    </main>
  );
}
