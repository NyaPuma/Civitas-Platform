import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TeamBoard } from "@/components/team-board";
import { fetchMembers } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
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
          <h1>{t("team.title")}</h1>
          <p>{t("team.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("admin:manage")) {
    return (
      <main className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("team.title")}</h1>
          <p>{t("team.noPermission")}</p>
          <Link className="button ghost" href="/">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const members = await fetchMembers(token);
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
          <Link className="button ghost" href="/resources">
            {t("nav.resources")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("team.boardTitle")}</h2>
            <p className="muted">{t("team.boardBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <TeamBoard initialMembers={members} currentUserId={session.id} />
      </section>
    </main>
  );
}
