import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { ParcelsBoard } from "@/components/parcels-board";
import { fetchLandParcels } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ParcelsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const t = await getTranslations();
  const tenant = await resolveTenant();
  const token = await getAccessToken();
  if (!tenant || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
  const parcels = await fetchLandParcels(token);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("territory.parcelsTitle")}</h1>
        <p>{t("territory.parcelsBody")}</p>
      </header>
      {parcels.degraded ? <DegradedNote /> : null}
      <section className="card">
        <ParcelsBoard
          initialParcels={parcels.items}
          canWrite={session.permissions.includes("layers:write")}
        />
      </section>
    </main>
  );
}
