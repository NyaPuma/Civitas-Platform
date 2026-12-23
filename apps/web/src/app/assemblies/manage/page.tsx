import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ASSEMBLY_MEETING_STATUSES } from "@civitas/contracts";
import { AssemblyBoard } from "@/components/assembly-board";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { domainLabel } from "@/lib/domain-labels";
import { fetchStaffMeetings } from "@/lib/participation";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/**
 * Staff assembly management index. Navigation hides this from operators
 * without `assembly:manage`, but the gate is here (and again, authoritatively,
 * in the service on every write).
 */
export default async function AssembliesManagePage() {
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
  if (!session.permissions.includes("assembly:manage")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("assemblies.manageTitle")}</h1>
          <p>{t("assemblies.noPermission")}</p>
        </section>
      </main>
    );
  }
  const token = await getAccessToken();
  const meetings = token ? await fetchStaffMeetings(token) : [];
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("assemblies.manageTitle")}
            description={t("assemblies.manageBody")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          <AssemblyBoard initialMeetings={meetings} canManage />
        </section>
      </main>
      <CivicMarginRail
        label={t("assemblies.manageTitle")}
        entries={ASSEMBLY_MEETING_STATUSES.map((status) => ({
          label: domainLabel(t, "meetingStatus", status),
          value: meetings.filter((meeting) => meeting.status === status)
            .length,
        }))}
      />
    </>
  );
}
