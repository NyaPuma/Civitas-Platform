import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { NoticeBoard } from "@/components/notice-board";
import { fetchNotices } from "@/lib/content";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function NoticesPage() {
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
          <h1>{t("notices.title")}</h1>
          <p>{t("notices.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const notices = await fetchNotices(token);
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
          {session.permissions.includes("admin:manage") ? (
            <Link className="button ghost" href="/team">
              {t("nav.team")}
            </Link>
          ) : null}
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("notices.boardTitle")}</h2>
            <p className="muted">{t("notices.boardBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <NoticeBoard
          initialNotices={notices}
          canWrite={session.permissions.includes("content:write")}
        />
      </section>
    </main>
  );
}
