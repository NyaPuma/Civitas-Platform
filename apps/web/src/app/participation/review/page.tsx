import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PROPOSAL_STATUSES } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { ProposalReviewBoard } from "@/components/proposal-review-board";
import { domainLabel } from "@/lib/domain-labels";
import { fetchStaffProposals } from "@/lib/participation";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/**
 * Staff evaluation board. The page is a convenience layer: the participation
 * service rejects every write without the right permission even if the URL is
 * opened directly.
 */
export default async function ReviewPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const t = await getTranslations();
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
  if (!session.permissions.includes("participation:review")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("review.title")}</h1>
          <p>{t("review.noPermission")}</p>
        </section>
      </main>
    );
  }
  const token = await getAccessToken();
  const proposals = token ? await fetchStaffProposals(token) : [];
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("review.title")}
            description={t("review.body")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          <ProposalReviewBoard
            initialProposals={proposals}
            canManage={session.permissions.includes("participation:manage")}
            canPublish={session.permissions.includes("participation:publish")}
          />
        </section>
      </main>
      <CivicMarginRail
        label={t("review.title")}
        entries={PROPOSAL_STATUSES.map((status) => ({
          label: domainLabel(t, "proposalStatus", status),
          value: proposals.filter((proposal) => proposal.status === status)
            .length,
        }))}
      />
    </>
  );
}
