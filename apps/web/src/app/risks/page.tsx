import { getTranslations } from "next-intl/server";
import type { RiskLevel } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { RiskBoard } from "@/components/risk-board";
import type { CivicTone } from "@/lib/civic-status";
import { fetchPublicRisks, fetchRisks } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

const RISK_TONES: Record<RiskLevel, CivicTone> = {
  low: "success",
  medium: "warning",
  high: "warning",
  critical: "critical",
};

export default async function RisksPage() {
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
  const publicRisks = await fetchPublicRisks();
  const session = await getSession();
  const token = await getAccessToken();
  const canRead = session?.permissions.includes("risks:read") ?? false;
  const risksResult =
    token && canRead
      ? await fetchRisks(token)
      : {
          items: [],
          pagination: { total: 0, limit: 50, offset: 0, hasMore: false },
        };
  const risks = risksResult.items;

  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{t("common.publicInformation")}</p>
        <h1>{t("risks.catalogueTitle")}</h1>
        <p className="edition-subtitle">{t("risks.catalogueBody")}</p>
      </header>

      <section className="edition-block">
        {publicRisks.items.length === 0 ? (
          <CivicEmptyState title={t("risks.empty")} />
        ) : (
          <CivicRecordList>
            {publicRisks.items.map((risk) => (
              <CivicRecordRow
                key={risk.id}
                title={risk.name}
                stamp={
                  <>
                    <CivicStatusStamp tone={RISK_TONES[risk.riskLevel]}>
                      {domainLabel(t, "riskLevel", risk.riskLevel)}
                    </CivicStatusStamp>
                    <span className="badge">
                      {domainLabel(t, "riskCategory", risk.category)}
                    </span>
                  </>
                }
                metadata={
                  <>
                    <span>{domainLabel(t, "geometryType", risk.geometryType)}</span>
                    {risk.mitigation ? <span>{risk.mitigation}</span> : null}
                  </>
                }
              />
            ))}
          </CivicRecordList>
        )}
      </section>

      {session && canRead ? (
        <section className="card edition-block" aria-labelledby="manage-risks-heading">
          <div className="card-header">
            <div>
              <h2 id="manage-risks-heading">{t("risks.manageTitle")}</h2>
              <p className="muted">{t("risks.manageBody")}</p>
            </div>
            <span className="badge">{domainLabel(t, "role", session.role)}</span>
          </div>
          <RiskBoard
            initialRisks={risks}
            initialPagination={risksResult.pagination}
            canWrite={session.permissions.includes("risks:write")}
          />
        </section>
      ) : null}
    </main>
  );
}
