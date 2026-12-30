import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DegradedNote } from "@/components/degraded-note";
import { PlansBoard } from "@/components/plans-board";
import { ProtectionBoard } from "@/components/protection-board";
import {
  fetchEmergencyPlans,
  fetchOperationLog,
  fetchShifts,
  fetchVolunteers,
} from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ProtectionPage() {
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
  const [log, plans, shifts, volunteers] = await Promise.all([
    fetchOperationLog(token),
    fetchEmergencyPlans(token),
    fetchShifts(token),
    fetchVolunteers(token),
  ]);
  const degraded = log.degraded || plans.degraded || shifts.degraded || volunteers.degraded;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.title")}</h1>
        <p>{t("protection.body")}</p>
      </header>
      {degraded ? <DegradedNote /> : null}
      <ProtectionBoard
        initialLog={log.items}
        initialShifts={shifts.items}
        initialVolunteers={volunteers.items}
        canWrite={session.permissions.includes("incidents:write")}
      />
      <section className="card">
        <h2>{t("protection.planTitle")}</h2>
        <PlansBoard
          initialPlans={plans.items}
          canWrite={session.permissions.includes("incidents:write")}
        />
      </section>
    </main>
  );
}
