import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { StockBoard } from "@/components/stock-board";
import { fetchStockItems } from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function StockPage() {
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
  const items = await fetchStockItems(token);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.stockTitle")}</h1>
        <p>{t("protection.stockBody")}</p>
      </header>
      {items.degraded ? <DegradedNote /> : null}
      <section className="card">
        <StockBoard
          initialItems={items.items}
          canWrite={session.permissions.includes("incidents:write")}
        />
      </section>
    </main>
  );
}
