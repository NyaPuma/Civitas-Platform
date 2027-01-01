import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackofficeBoard } from "@/components/backoffice-board";
import { BackofficeExtraBoard } from "@/components/backoffice-extra-board";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function BackofficePage() {
  const session = await getSession();
  if (!session) redirect("/login");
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
  if (!session.permissions.includes("incidents:read")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("backoffice.title")}</h1>
          <p>{t("backoffice.noPermission")}</p>
        </section>
      </main>
    );
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("backoffice.pageTitle")}</h1>
        <p>{t("backoffice.pageBody")}</p>
      </header>
      <BackofficeBoard
        canTreasury={session.permissions.includes("admin:manage")}
      />
      <BackofficeExtraBoard
        canAdmin={session.permissions.includes("admin:manage")}
      />
    </main>
  );
}
