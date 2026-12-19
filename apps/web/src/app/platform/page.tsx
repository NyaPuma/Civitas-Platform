import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PlatformTenantBoard } from "@/components/platform-tenant-board";
import { fetchPlatformTenants } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function PlatformPage() {
  const t = await getTranslations();
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>{t("platform.title")}</h1>
          <p>{t("platform.signInPrompt")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.platformAdmin) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>{t("platform.title")}</h1>
          <p>{t("platform.restricted")}</p>
          <Link className="button ghost" href="/">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const tenants = await fetchPlatformTenants(token);
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.platformAdministration")}</p>
          <h1>{t("platform.municipalitiesTitle")}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.dashboard")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("platform.lifecycleTitle")}</h2>
            <p className="muted">{t("platform.lifecycleBody")}</p>
          </div>
          <span className="badge">{t("platform.adminBadge")}</span>
        </div>
        <PlatformTenantBoard initialTenants={tenants} />
      </section>
    </main>
  );
}
