import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { WorkOrdersBoard } from "@/components/work-orders-board";
import { fetchWorkOrders } from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function WorkOrdersPage() {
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
  const orders = await fetchWorkOrders(token);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.woTitle")}</h1>
      </header>
      {orders.degraded ? <DegradedNote /> : null}
      <section className="card">
        <WorkOrdersBoard
          initialOrders={orders.items}
          canWrite={session.permissions.includes("incidents:write")}
        />
      </section>
    </main>
  );
}
