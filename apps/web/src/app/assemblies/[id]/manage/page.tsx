import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { AssemblyDetailBoard } from "@/components/assembly-board";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { domainLabel } from "@/lib/domain-labels";
import { formatDateTime } from "@/lib/format";
import { fetchStaffMeeting } from "@/lib/participation";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/**
 * Staff management of one meeting. The page guard mirrors the service: an
 * operator without `assembly:manage` sees the denial, and every write is
 * re-authorized by the participation service anyway.
 */
export default async function AssemblyManagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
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
  const detail = token ? await fetchStaffMeeting(token, id) : null;
  if (!detail) notFound();
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <AssemblyDetailBoard initialDetail={detail} canManage />
      </main>
      <CivicMarginRail
        label={t("assemblies.manageTitle")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          {
            label: t("fields.status"),
            value: domainLabel(t, "meetingStatus", detail.status),
          },
          {
            label: t("fields.startsAt"),
            value: formatDateTime(locale, new Date(detail.startsAt), "UTC"),
          },
          {
            label: t("assemblies.agendaTitle"),
            value: detail.agendaItems.length,
          },
        ]}
      />
    </>
  );
}
