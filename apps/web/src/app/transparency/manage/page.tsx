import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { TransparencyBoard } from "@/components/transparency-board";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TransparencyManagePage() {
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
  if (!session.permissions.includes("participation:manage")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("transparency.manageTitle")}</h1>
          <p>{t("transparency.noPermission")}</p>
        </section>
      </main>
    );
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("transparency.manageTitle")}</h1>
        <p>{t("transparency.manageBody")}</p>
      </header>
      <TransparencyBoard
        canSensitive={session.permissions.includes("protection:sensitive")}
      />
    </main>
  );
}
