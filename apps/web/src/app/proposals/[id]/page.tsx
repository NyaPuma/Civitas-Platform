import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicRecordDetail } from "@/components/civic/civic-record-detail";
import { domainLabel } from "@/lib/domain-labels";
import { formatCurrency, formatDate } from "@/lib/format";
import { fetchPublicProposal } from "@/lib/participation";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ProposalPage({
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
  const proposal = await fetchPublicProposal(id);
  if (!proposal) notFound();

  const category = domainLabel(t, "proposalCategory", proposal.category);
  const status = domainLabel(t, "proposalStatus", proposal.status);
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("proposals.title")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <CivicRecordDetail
          id="proposal"
          eyebrow={proposal.reference}
          title={proposal.title}
          stamp={status}
          metadata={
            <Link href={`/participation/${proposal.cycleId}`}>
              {t("proposals.backToCycle")}
            </Link>
          }
        >
          <p>{proposal.description}</p>
          {proposal.revised ? (
            <p className="muted">
              <span className="badge">{t("review.revised")}</span>{" "}
              {t("review.revisedNotice")}
            </p>
          ) : null}
          {proposal.geometry ? (
            <p className="muted">
              {proposal.geometry.lat.toFixed(4)},{" "}
              {proposal.geometry.lon.toFixed(4)} ·{" "}
              <Link href="/">{t("proposals.mapLink")}</Link>
            </p>
          ) : null}
        </CivicRecordDetail>
      </main>
      <CivicMarginRail
        label={t("proposals.title")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          { label: t("recordRail.reference"), value: proposal.reference },
          { label: t("fields.category"), value: category },
          { label: t("fields.status"), value: status },
          ...(proposal.estimatedCostCents === null
            ? []
            : [
                {
                  label: t("proposals.estimatedCost"),
                  value: formatCurrency(locale, proposal.estimatedCostCents),
                },
              ]),
          {
            label: t("proposals.submittedAt"),
            value: formatDate(locale, new Date(proposal.submittedAt)),
          },
        ]}
      />
    </>
  );
}
