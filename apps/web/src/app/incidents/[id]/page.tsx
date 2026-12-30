import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { IncidentStatusControls } from "@/components/incident-status-controls";
import { IncidentAssignments } from "@/components/incident-assignments";
import { IncidentTrackingMeta } from "@/components/incident-tracking-meta";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicRecordDetail } from "@/components/civic/civic-record-detail";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { CivicTimeline } from "@/components/civic/civic-timeline";
import { statusTone } from "@/lib/civic-status";
import { formatDateTime } from "@/lib/format";
import { WorkOrdersBoard } from "@/components/work-orders-board";
import {
  fetchAssignments,
  fetchIncident,
  fetchIncidentHistory,
  fetchIncidentPhotos,
  fetchResources,
  fetchWorkOrders,
} from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

export default async function IncidentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("incidents.title")}</h1>
          <p>{t("incidents.signInToView")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const { id } = await params;
  const incident = await fetchIncident(token, id);
  if (!incident) notFound();
  const history = await fetchIncidentHistory(token, id);
  const assignments = await fetchAssignments(token, id);
  const resources = await fetchResources(token);
  const [photos, workOrders] = await Promise.all([
    fetchIncidentPhotos(token, id),
    fetchWorkOrders(token),
  ]);

  const reference = `INC-${incident.id.slice(0, 8).toUpperCase()}`;

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{incident.title}</h1>
        </header>

        <CivicRecordDetail
          id="incident"
          eyebrow={reference}
          title={t("incidents.details")}
          stamp={
            <>
              <CivicStatusStamp tone={statusTone(incident.status)}>
                {domainLabel(t, "incidentStatus", incident.status)}
              </CivicStatusStamp>
              <span className={`severity severity-${incident.severity}`}>
                {domainLabel(t, "incidentSeverity", incident.severity)}
              </span>
            </>
          }
          metadata={
            <>
              <span>{domainLabel(t, "incidentType", incident.type)}</span>
              {incident.reportCategory ? (
                <span>
                  {domainLabel(t, "reportCategory", incident.reportCategory)}
                </span>
              ) : null}
              <span>{domainLabel(t, "incidentSource", incident.source)}</span>
              <IncidentTrackingMeta
                incident={incident}
                locale={locale}
                t={t}
              />
              {incident.location ? <span>{incident.location}</span> : null}
              <span>
                {t("incidents.reported", {
                  date: formatDateTime(
                    locale,
                    new Date(incident.occurredAt),
                    "UTC",
                  ),
                  version: incident.version,
                })}
              </span>
            </>
          }
        >
          {incident.description ? <p>{incident.description}</p> : null}

          {session.permissions.includes("incidents:write") ? (
            <IncidentStatusControls incident={incident} />
          ) : null}

          <IncidentAssignments
            incidentId={incident.id}
            incidentVersion={incident.version}
            assignments={assignments}
            resources={resources}
            canWrite={session.permissions.includes("incidents:write")}
          />

          <h3>{t("incidents.history")}</h3>
          {photos.length > 0 ? (
            <section>
              <h3>{t("suggest.photo")}</h3>
              <ul className="record-list">
                {photos.map((photo) => (
                  <li key={photo.id}>
                    {photo.downloadUrl ? (
                      <a href={photo.downloadUrl} target="_blank" rel="noreferrer">
                        {photo.contentType} · {photo.sizeBytes} B
                      </a>
                    ) : (
                      <span>{photo.contentType} · {photo.sizeBytes} B</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p>
            <Link href={`/incidents/${id}/report`}>
              {t("protection.aarOpen")}
            </Link>
          </p>
          <section>
            <h3>{t("protection.woTitle")}</h3>
            <WorkOrdersBoard
              initialOrders={workOrders.items}
              canWrite={session.permissions.includes("incidents:write")}
              incidentId={id}
            />
          </section>
          <CivicTimeline
            label={t("incidents.history")}
            entries={history.map((entry) => ({
              key: entry.id,
              stamp: (
                <CivicStatusStamp
                  tone={statusTone(entry.toStatus ?? "reported")}
                >
                  {entry.toStatus
                    ? domainLabel(t, "incidentStatus", entry.toStatus)
                    : t("incidents.unknownStatus")}
                </CivicStatusStamp>
              ),
              title:
                entry.action === "created"
                  ? t("incidents.created")
                  : t("incidents.statusChanged"),
              meta: t("incidents.historyMeta", {
                date: formatDateTime(
                  locale,
                  new Date(entry.occurredAt),
                  "UTC",
                ),
                actor: entry.actorUserId.slice(0, 8),
              }),
            }))}
          />
        </CivicRecordDetail>
      </main>
      <CivicMarginRail
        label={t("incidents.railLabel")}
        entries={[
          { label: t("recordRail.reference"), value: reference },
          {
            label: t("fields.status"),
            value: (
              <CivicStatusStamp tone={statusTone(incident.status)}>
                {domainLabel(t, "incidentStatus", incident.status)}
              </CivicStatusStamp>
            ),
          },
          { label: t("recordRail.version"), value: incident.version },
          {
            label: t("dashboard.lastUpdate"),
            value: formatDateTime(locale, new Date(incident.updatedAt), "UTC"),
          },
          {
            label: t("incidents.assignedResources"),
            value:
              assignments.length === 0
                ? t("incidents.noAssignments")
                : assignments.map((assignment) => assignment.resourceName).join(" · "),
          },
        ]}
      />
    </>
  );
}
