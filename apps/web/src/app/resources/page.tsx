import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ResourceBoard } from "@/components/resource-board";
import { realtimePort } from "@/lib/env";
import { fetchResources } from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ResourcesPage() {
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
          <h1>{t("resources.title")}</h1>
          <p>{t("resources.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const resources = await fetchResources(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.dashboard")}
          </Link>
          <Link className="button ghost" href="/map">
            {t("nav.map")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("resources.boardTitle")}</h2>
            <p className="muted">{t("resources.boardBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <ResourceBoard
          initialResources={resources}
          realtimePort={realtimePort()}
          canWrite={session.permissions.includes("resources:write")}
        />
      </section>
    </main>
  );
}
