import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { PrintButton } from "@/components/print-button";
import { AarForm } from "@/components/aar-form";
import { fetchIncidentAar } from "@/lib/operations";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function IncidentReportPage({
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
          <h1>{t("protection.aarTitle")}</h1>
          <p>{t("errors.serviceUnavailable")}</p>
        </section>
      </main>
    );
  }
  const aar = await fetchIncidentAar(token, id);
  if (!aar) notFound();
  const seconds = (value: number | null) =>
    value === null ? "—" : `${value} ${t("protection.seconds")}`;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.aarTitle")}</h1>
        <p>
          {t("protection.woStatus")}: {domainLabel(t, "incidentStatus", aar.status)}
        </p>
        <p>
          {t("protection.aarToActive")}: {seconds(aar.timeToActiveSeconds)} ·{" "}
          {t("protection.aarToResolved")}: {seconds(aar.timeToResolveSeconds)}
        </p>
      </header>
      <section className="card">
        <h2>{t("protection.aarTimeline")}</h2>
        <ul className="record-list">
          {aar.timeline.map((entry, index) => (
            <li key={`${entry.occurredAt}-${entry.action}-${index}`}>
              <span className="muted">
                {formatDateTime(locale, new Date(entry.occurredAt))}
              </span>{" "}
              <strong>{domainLabel(t, "incidentHistoryAction", entry.action as "created")}</strong>
              {entry.toStatus
                ? ` → ${domainLabel(t, "incidentStatus", entry.toStatus)}`
                : ""}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>{t("protection.aarLessons")}</h2>
        <p>{aar.report?.lessonsLearned || "—"}</p>
        <h2>{t("protection.aarRecommendations")}</h2>
        <p>{aar.report?.recommendations || "—"}</p>
        {session.permissions.includes("incidents:write") ? (
          <AarForm
            incidentId={id}
            initialLessons={aar.report?.lessonsLearned ?? ""}
            initialRecommendations={aar.report?.recommendations ?? ""}
          />
        ) : null}
        <PrintButton label={t("edicts.print")} />
      </section>
    </main>
  );
}
