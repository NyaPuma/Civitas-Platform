import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicRecordDetail } from "@/components/civic/civic-record-detail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { fetchPublicAssembly } from "@/lib/participation";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AssemblyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
  const meeting = await fetchPublicAssembly(id);
  if (!meeting) notFound();

  const dateTime = (value: string) =>
    formatDateTime(locale, new Date(value), "UTC");

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("assemblies.title")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <CivicRecordDetail
          id="meeting"
          eyebrow={domainLabel(t, "meetingType", meeting.type)}
          title={meeting.title}
          stamp={domainLabel(t, "meetingStatus", meeting.status)}
          metadata={
            <Link href="/assemblies">{t("assemblies.title")}</Link>
          }
        >
          {meeting.description ? <p>{meeting.description}</p> : null}
          <p className="muted">
            {dateTime(meeting.startsAt)}
            {meeting.location ? ` · ${meeting.location}` : ""}
          </p>
          {meeting.minutes ? (
            <p>
              <a href={meeting.minutes.url}>{meeting.minutes.title}</a>
            </p>
          ) : null}
        </CivicRecordDetail>

        <section className="card">
          <CivicSectionHeader title={t("assemblies.agendaTitle")} />
          {meeting.agendaItems.length === 0 ? (
            <CivicEmptyState title={t("assemblies.emptyAgenda")} />
          ) : (
            meeting.agendaItems.map((item) => (
              <section key={item.id} className="stack">
                <h3>
                  {item.position}. {item.title}{" "}
                  <span className="badge">
                    {domainLabel(t, "agendaItemStatus", item.status)}
                  </span>
                </h3>
                {item.description ? <p>{item.description}</p> : null}
                {item.motions.map((motion) => (
                  <div key={motion.id} className="stack">
                    <p>
                      {motion.text}{" "}
                      <span className="badge">
                        {domainLabel(t, "motionStatus", motion.status)}
                      </span>
                    </p>
                    {motion.decisionText ? (
                      <p className="muted">{motion.decisionText}</p>
                    ) : null}
                    {motion.votingRecords.map((record) => (
                      <p key={record.id}>
                        {domainLabel(t, "voteOutcome", record.outcome)} ·{" "}
                        {t("assemblies.votesSummary", {
                          votesFor: record.votesFor,
                          votesAgainst: record.votesAgainst,
                          abstentions: record.abstentions,
                        })}{" "}
                        <span className="muted">
                          {dateTime(record.publishedAt)}
                        </span>
                      </p>
                    ))}
                  </div>
                ))}
              </section>
            ))
          )}
        </section>

      </main>
      <CivicMarginRail
        label={t("assemblies.title")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          { label: t("fields.type"), value: domainLabel(t, "meetingType", meeting.type) },
          {
            label: t("fields.status"),
            value: domainLabel(t, "meetingStatus", meeting.status),
          },
          {
            label: t("fields.startsAt"),
            value: dateTime(meeting.startsAt),
          },
          ...(meeting.location
            ? [{ label: t("fields.location"), value: meeting.location }]
            : []),
        ]}
      />
    </>
  );
}
