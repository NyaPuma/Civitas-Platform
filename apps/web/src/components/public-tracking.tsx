import type { LocaleCode, PublicIncidentTracking } from "@civitas/contracts";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { CivicTimeline } from "@/components/civic/civic-timeline";
import { statusTone } from "@/lib/civic-status";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { isSlaOverdue } from "@/lib/incident-tracking";

export interface PublicTrackingProps {
  tracking: PublicIncidentTracking;
  locale: LocaleCode;
  t: (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
}

/** Public, anonymized timeline for the holder of a tracking code. */
export function PublicTracking({
  tracking,
  locale,
  t,
}: PublicTrackingProps) {
  const overdue = isSlaOverdue(tracking);
  const showSla = tracking.status === "reported" && tracking.slaDueAt !== null;
  return (
    <section
      className="card civic-record-detail"
      aria-labelledby="public-tracking-heading"
    >
      <header className="civic-record-detail-head">
        <p className="eyebrow">
          {domainLabel(t, "reportCategory", tracking.category)}
        </p>
        <div className="civic-record-detail-title">
          <h2 id="public-tracking-heading">{t("incidents.details")}</h2>
          <CivicStatusStamp tone={statusTone(tracking.status)}>
            {domainLabel(t, "incidentStatus", tracking.status)}
          </CivicStatusStamp>
        </div>
        <div className="civic-record-detail-meta">
          <span>{domainLabel(t, "reportCategory", tracking.category)}</span>
          {tracking.alsoSeenCount > 0 ? (
            <span className="badge">
              {t("incidents.alsoReported", {
                count: tracking.alsoSeenCount,
              })}
            </span>
          ) : null}
        </div>
      </header>

      {showSla ? (
        <p className={overdue ? "alert" : "muted"}>
          {t("incidents.slaDue", {
            date: formatDateTime(
              locale,
              new Date(tracking.slaDueAt!),
              "UTC",
            ),
          })}
          {overdue ? <strong> · {t("incidents.overdue")}</strong> : null}
        </p>
      ) : null}

      <CivicTimeline
        label={t("incidents.history")}
        entries={tracking.timeline.map((step) => ({
          key: step.status,
          title: t(`incidents.trackingSteps.${step.status}`),
          meta: (
            <time dateTime={step.at}>
              {t("common.utcDateTime", {
                date: formatDateTime(locale, new Date(step.at), "UTC"),
              })}
            </time>
          ),
        }))}
      />
    </section>
  );
}
