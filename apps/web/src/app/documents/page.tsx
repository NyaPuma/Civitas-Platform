import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DocumentBoard } from "@/components/document-board";
import { fetchDocuments } from "@/lib/content";
import { realtimePort } from "@/lib/env";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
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
          <h1>{t("documents.title")}</h1>
          <p>{t("documents.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const documents = await fetchDocuments(token);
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
          <Link className="button ghost" href="/notices">
            {t("nav.notices")}
          </Link>
        </nav>
      </header>
      <section className="card">
        <div className="card-header">
          <div>
            <h2>{t("documents.boardTitle")}</h2>
            <p className="muted">{t("documents.boardBody")}</p>
          </div>
          <span className="badge">{session.role.replace("_", " ")}</span>
        </div>
        <DocumentBoard
          initialDocuments={documents}
          realtimePort={realtimePort()}
          canWrite={session.permissions.includes("documents:write")}
        />
      </section>
    </main>
  );
}
