import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { VulnerableBoard } from "@/components/vulnerable-board";
import { fetchVulnerableContacts } from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function VulnerablePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const t = await getTranslations();
  const tenant = await resolveTenant();
  const token = await getAccessToken();
  if (!tenant || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
  const canAccess = session.permissions.includes("protection:sensitive");
  const contacts = canAccess
    ? await fetchVulnerableContacts(token)
    : { items: [], degraded: false };
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.vulnerableTitle")}</h1>
        <p>{t("protection.vulnerableBody")}</p>
      </header>
      <section className="card">
        {canAccess ? (
          <>
            {contacts.degraded ? <DegradedNote /> : null}
            <VulnerableBoard initialContacts={contacts.items} />
          </>
        ) : (
          <p role="alert">{t("protection.vulnerableForbidden")}</p>
        )}
      </section>
    </main>
  );
}
