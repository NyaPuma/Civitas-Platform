import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BUDGET_CYCLE_STATUSES } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { ResultsBoard } from "@/components/results-board";
import { domainLabel } from "@/lib/domain-labels";
import { fetchStaffCycles } from "@/lib/participation";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/**
 * Staff allocation and publication board. The page only decides which
 * controls are worth rendering: the participation service recomputes the
 * allocation server-side and rejects every write without the permission.
 */
export default async function ResultsPage() {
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
  const canManage = session.permissions.includes("participation:manage");
  const canPublish = session.permissions.includes("participation:publish");
  if (!canManage && !canPublish) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("results.title")}</h1>
          <p>{t("results.noPermission")}</p>
        </section>
      </main>
    );
  }
  const token = await getAccessToken();
  const cycles = token ? await fetchStaffCycles(token) : [];
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("results.title")}
            description={t("results.body")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          <ResultsBoard
            initialCycles={cycles}
            canManage={canManage}
            canPublish={canPublish}
          />
        </section>
      </main>
      <CivicMarginRail
        label={t("results.title")}
        entries={BUDGET_CYCLE_STATUSES.map((status) => ({
          label: domainLabel(t, "cycleStatus", status),
          value: cycles.filter((cycle) => cycle.status === status).length,
        }))}
      />
    </>
  );
}
