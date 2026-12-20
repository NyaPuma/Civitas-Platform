import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MapExplorer } from "@/components/map-explorer";
import { basemapConfig, realtimePort } from "@/lib/env";
import { fetchLayers, fetchSupportPoints } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function MapPage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("map.title")}</h1>
          <p>{t("map.signInToView")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const layers = await fetchLayers(token);
  const supportPoints = await fetchSupportPoints(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/workspace">
            {t("nav.dashboard")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("map.title")}</h2>
            <p className="muted">{t("map.body")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <MapExplorer
          initialLayers={layers}
          supportPoints={supportPoints}
          basemap={basemapConfig()}
          realtimePort={realtimePort()}
        />
      </section>
    </main>
  );
}
