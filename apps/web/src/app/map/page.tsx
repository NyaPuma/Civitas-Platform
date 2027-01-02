import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BasemapSwitch } from "@/components/basemap-switch";
import { DegradedNote } from "@/components/degraded-note";
import { LiveMap } from "@/components/live-map";
import { MapExplorer } from "@/components/map-explorer";
import {
  basemapConfig,
  basemapStyles,
  realtimePort,
  satelliteBasemapConfig,
} from "@/lib/env";
import {
  fetchLayers,
  fetchPublicRisks,
  fetchPublicSupportPoints,
  fetchSupportPoints,
} from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ basemap?: string }>;
}) {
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
  const { basemap: styleParam } = await searchParams;
  const styles = basemapStyles(tenant.basemapTilesUrl);
  const currentStyle =
    styles.find((style) => style.id === styleParam)?.id ??
    styles[0]?.id ??
    "default";
  const basemap = basemapConfig(currentStyle, tenant.basemapTilesUrl);

  const session = await getSession();
  const token = await getAccessToken();
  const switcher = (
    <BasemapSwitch
      styles={styles}
      currentStyleId={currentStyle}
      basePath="/map"
    />
  );

  if (!session || !token) {
    const [supportPoints, risks] = await Promise.all([
      fetchPublicSupportPoints(),
      fetchPublicRisks(),
    ]);
    const degraded =
      (supportPoints as { degraded?: boolean }).degraded ||
      (risks as { degraded?: boolean }).degraded;
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <h1 className="sr-only">
          {t("map.publicTitle")} — {t("map.publicBody")}
        </h1>
        {degraded ? <DegradedNote /> : null}
        <div className="map-fullbleed">
          <LiveMap
            basemap={basemap}
            realtimePort={realtimePort()}
            anonymous
            variant="stage"
            supportPoints={supportPoints.items}
            risks={risks.items}
          />
          <div className="map-stage-controls">
            {switcher}
            <Link className="button-secondary" href="/coverage">
              {t("territory.coverageTitle")}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const layers = await fetchLayers(token);
  const supportPointsResult = await fetchSupportPoints(token, { limit: 200 });
  return (
    <>
      <div className="shell">{switcher}</div>
      <MapExplorer
        initialLayers={layers}
        supportPoints={supportPointsResult.items}
        basemap={basemap}
        compareBasemap={satelliteBasemapConfig(tenant.basemapTilesUrl)}
        realtimePort={realtimePort()}
        tenantName={tenant.name}
        role={session.role}
      />
    </>
  );
}
