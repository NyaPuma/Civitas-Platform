import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SupportPointBoard } from "@/components/support-point-board";
import { fetchSupportPoints } from "@/lib/geospatial";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ManageSupportPointsPage() {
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
          <h1>{t("supportPoints.title")}</h1>
          <p>{t("supportPoints.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("support-points:read")) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>{t("supportPoints.title")}</h1>
          <p>{t("supportPoints.noPermission")}</p>
          <Link className="button ghost" href="/">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const points = await fetchSupportPoints(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.dashboard")}
          </Link>
          <Link className="button ghost" href="/support-points">
            {t("nav.publicList")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("supportPoints.title")}</h2>
            <p className="muted">{t("supportPoints.manageBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <SupportPointBoard
          initialPoints={points}
          canWrite={session.permissions.includes("support-points:write")}
        />
      </section>
    </main>
  );
}
