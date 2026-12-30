import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TerritorialWorkspace } from "@/components/territorial-workspace";
import { basemapConfig, realtimePort } from "@/lib/env";
import { fetchTerritorialAssessments } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TerritorialPage() {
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
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("territorial.title")}</h1>
          <p>{t("territorial.signInToAnalyse")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("territorial:read")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("territorial.title")}</h1>
          <p>{t("territorial.noAccess")}</p>
        </section>
      </main>
    );
  }
  const assessments = await fetchTerritorialAssessments(token);

  return (
    <TerritorialWorkspace
      initialAssessments={assessments}
      canWrite={session.permissions.includes("territorial:write")}
      basemap={basemapConfig(undefined, tenant.basemapTilesUrl)}
      realtimePort={realtimePort()}
      tenantName={tenant.name}
      role={session.role}
    />
  );
}
