import type { Incident, LocaleCode } from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";
import { isSlaOverdue } from "@/lib/incident-tracking";

export interface IncidentTrackingMetaProps {
  incident: Pick<
    Incident,
    "status" | "trackingCode" | "alsoSeenCount" | "slaDueAt"
  >;
  locale: LocaleCode;
  t: (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
}

/** Staff-only tracking fields; never render this on a public projection. */
export function IncidentTrackingMeta({
  incident,
  locale,
  t,
}: IncidentTrackingMetaProps) {
  const overdue = isSlaOverdue(incident);
  return (
    <>
      {incident.trackingCode ? (
        <span className="badge" dir="ltr">
          {incident.trackingCode}
        </span>
      ) : null}
      {incident.alsoSeenCount > 0 ? (
        <span className="badge">
          {t("incidents.alsoReported", { count: incident.alsoSeenCount })}
        </span>
      ) : null}
      {incident.slaDueAt ? (
        <span className="muted">
          {t("incidents.slaDue", {
            date: formatDateTime(
              locale,
              new Date(incident.slaDueAt),
              "UTC",
            ),
          })}
        </span>
      ) : null}
      {overdue ? (
        <span className="badge status-overdue">{t("incidents.overdue")}</span>
      ) : null}
    </>
  );
}
