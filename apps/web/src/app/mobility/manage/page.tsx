import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { GtfsImportBoard } from "@/components/gtfs-import-board";
import { MobilityBoard } from "@/components/mobility-board";
import { basemapConfig } from "@/lib/env";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function MobilityManagePage() {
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
  if (!session.permissions.includes("incidents:read")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("mobility.manageTitle")}</h1>
          <p>{t("mobility.noPermission")}</p>
        </section>
      </main>
    );
  }
  const canWrite = session.permissions.includes("incidents:write");
  const canImport = session.permissions.includes("layers:import");
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("mobility.manageTitle")}</h1>
        <p>{t("mobility.manageBody")}</p>
      </header>
      <MobilityBoard
        canWrite={canWrite}
        basemap={basemapConfig(undefined, tenant.basemapTilesUrl)}
      />
      {canImport ? (
        <section className="edition-block" aria-labelledby="mobility-gtfs-import">
          <CivicSectionHeader
            title={<span id="mobility-gtfs-import">{t("mobility.gtfsTitle")}</span>}
            description={t("mobility.gtfsBody")}
          />
          <GtfsImportBoard />
        </section>
      ) : null}
    </main>
  );
}
