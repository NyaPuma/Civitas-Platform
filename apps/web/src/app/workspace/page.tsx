import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { OperationalFeed } from "@/components/operational-feed";
import { realtimePort } from "@/lib/env";
import { fetchIncidents } from "@/lib/operations";
import { canWrite, getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function WorkspacePage() {
  const session = await getSession();
  if (!session) redirect("/login");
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
  if (tenant.status !== "active") {
    return (
      <main className="shell">
        <section className="card empty-state">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("errors.serviceUnavailable")}</h1>
          <p>{t("errors.serviceSuspended")}</p>
        </section>
      </main>
    );
  }
  const token = await getAccessToken();
  const incidents = token ? await fetchIncidents(token) : [];

  return (
    <>
      <main className="shell">
        <header className="masthead">
          <div>
            <p className="eyebrow">{t("common.municipalOperations")}</p>
            <h1>{tenant.name}</h1>
          </div>
        </header>
        <section
          className="card"
          id="operational-feed"
          aria-labelledby="operational-feed-heading"
        >
          <div className="card-header">
            <div>
              <h2 id="operational-feed-heading">{t("dashboard.feedTitle")}</h2>
              <p className="muted">
                {session.displayName} · {session.email}
              </p>
            </div>
            <span className="badge">{session.role.replace("_", " ")}</span>
          </div>
          <OperationalFeed
            initialIncidents={incidents}
            realtimePort={realtimePort()}
            canWrite={canWrite(session)}
          />
        </section>
      </main>
      <CivicMarginRail
        label={t("nav.workspace")}
        entries={[
          {
            label: t("dashboard.sections"),
            value: (
              <a href="#operational-feed">{t("dashboard.feedTitle")}</a>
            ),
          },
          {
            label: t("dashboard.liveState"),
            value: t("dashboard.incidentCount", { count: incidents.length }),
          },
          { label: t("dashboard.municipality"), value: tenant.name },
        ]}
      />
    </>
  );
}
