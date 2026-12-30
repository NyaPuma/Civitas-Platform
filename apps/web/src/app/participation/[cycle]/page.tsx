import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicTabs } from "@/components/civic/civic-tabs";
import { ProposalForm } from "@/components/proposal-form";
import { VotingSection } from "./voting-section";
import { domainLabel } from "@/lib/domain-labels";
import { basemapConfig } from "@/lib/env";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  fetchPublicCycle,
  fetchPublicProposals,
  fetchVotingState,
} from "@/lib/participation";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ParticipationCyclePage({
  params,
}: {
  params: Promise<{ cycle: string }>;
}) {
  const { cycle: cycleId } = await params;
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
  const cycle = await fetchPublicCycle(cycleId);
  if (!cycle) notFound();
  const proposals = await fetchPublicProposals(cycle.id);
  const voting =
    cycle.status === "voting" ? await fetchVotingState(cycle.id) : null;

  const date = (value: string) => formatDate(locale, new Date(value));
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">
            {t("participation.title")} · {cycle.year}
          </p>
          <h1>{cycle.name}</h1>
          {cycle.description ? (
            <p className="edition-subtitle">{cycle.description}</p>
          ) : null}
        </header>
        <p style={{ marginBlockEnd: "var(--space-4)" }}>
          <Link href="/participation">← {t("participation.title")}</Link>
        </p>

        <CivicTabs
          label={cycle.name}
          tabs={[
            {
              id: "proposals",
              label: t("proposals.publishedTitle"),
              count: proposals.length,
              content: (
                <section>
                  {proposals.length === 0 ? (
                    <CivicEmptyState title={t("proposals.empty")} />
                  ) : (
                    <CivicRecordList label={t("proposals.publishedTitle")}>
                      {proposals.map((proposal) => (
                        <CivicRecordRow
                          key={proposal.id}
                          title={
                            <Link href={`/proposals/${proposal.id}`}>
                              {proposal.title}
                            </Link>
                          }
                          stamp={domainLabel(t, "proposalStatus", proposal.status)}
                          metadata={
                            <>
                              {domainLabel(t, "proposalCategory", proposal.category)} ·{" "}
                              {proposal.reference} ·{" "}
                              {date(proposal.submittedAt)}
                            </>
                          }
                        />
                      ))}
                    </CivicRecordList>
                  )}
                </section>
              ),
            },
            ...(cycle.status === "submission"
              ? [
                  {
                    id: "submit",
                    label: t("proposals.formTitle"),
                    content: (
                      <section className="card" aria-label={t("proposals.formTitle")}>
                        <ProposalForm cycleId={cycle.id} basemap={basemapConfig(undefined, tenant.basemapTilesUrl)} />
                      </section>
                    ),
                  },
                ]
              : []),
            ...(cycle.status === "voting"
              ? [
                  {
                    id: "vote",
                    label: t("participation.votingWindow"),
                    content: (
                      <VotingSection
                        cycleId={cycle.id}
                        voting={voting}
                        proposals={proposals}
                      />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </main>
      <CivicMarginRail
        label={t("participation.title")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          {
            label: t("fields.status"),
            value: domainLabel(t, "cycleStatus", cycle.status),
          },
          {
            label: t("participation.submissionWindow"),
            value: `${date(cycle.submissionOpensAt)} – ${date(cycle.submissionClosesAt)}`,
          },
          {
            label: t("participation.votingWindow"),
            value: `${date(cycle.votingOpensAt)} – ${date(cycle.votingClosesAt)}`,
          },
          {
            label: t("participation.budget"),
            value: formatCurrency(locale, cycle.budgetCents),
          },
        ]}
      />
    </>
  );
}
