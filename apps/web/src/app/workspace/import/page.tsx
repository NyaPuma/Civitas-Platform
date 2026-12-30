import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ImportBoard } from "@/components/import-board";
import { fetchLayers } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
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
  if (!session.permissions.includes("layers:import")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p role="alert">{t("errors.serviceUnavailable")}</p>
        </section>
      </main>
    );
  }
  const layers = await fetchLayers(token);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("territory.importTitle")}</h1>
      </header>
      <section className="card">
        <ImportBoard layers={layers} />
      </section>
    </main>
  );
}
