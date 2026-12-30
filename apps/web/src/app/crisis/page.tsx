import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CrisisRefresher } from "@/components/crisis-board";
import { DegradedNote } from "@/components/degraded-note";
import { realtimePort } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { fetchPublicSupportPoints } from "@/lib/geospatial";
import {
  fetchEmergencyPlans,
  fetchIncidents,
  fetchOperationLog,
} from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

export default async function CrisisPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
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
  const [incidents, plans, log, shelters] = await Promise.all([
    fetchIncidents(token),
    fetchEmergencyPlans(token),
    fetchOperationLog(token),
    fetchPublicSupportPoints(),
  ]);
  const byStatus = new Map<string, number>();
  for (const incident of incidents) {
    byStatus.set(incident.status, (byStatus.get(incident.status) ?? 0) + 1);
  }
  const activePlans = plans.items.filter(
    (plan) => plan.activationLevel !== "inactive",
  );
  const openShelters = shelters.items.filter(
    (point) =>
      point.kind === "shelter" &&
      (point.capacity === null || point.occupiedCount < point.capacity),
  );
  const degraded = plans.degraded || log.degraded;
  return (
    <main id="main-content" tabIndex={-1} className="shell crisis-wallboard">
      <CrisisRefresher realtimePort={realtimePort()} />
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("protection.crisisTitle")}</h1>
        <p>{t("protection.crisisBody")}</p>
      </header>
      {degraded ? <DegradedNote /> : null}
      <section className="card">
        <h2>{t("protection.crisisIncidents")}</h2>
        <ul className="record-list">
          {["reported", "active", "resolved"].map((status) => (
            <li key={status}>
              <strong>{domainLabel(t, "incidentStatus", status as "reported")}</strong>:{" "}
              {byStatus.get(status) ?? 0}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>{t("protection.crisisPlans")}</h2>
        {activePlans.length === 0 ? (
          <p>—</p>
        ) : (
          <ul className="record-list">
            {activePlans.map((plan) => (
              <li key={plan.id}>
                <strong>{plan.code}</strong> — {plan.title} (
                {t(`protection.level_${plan.activationLevel}` as "protection.level_alert")})
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2>{t("protection.crisisShelters")}</h2>
        {openShelters.length === 0 ? (
          <p>—</p>
        ) : (
          <ul className="record-list">
            {openShelters.map((point) => (
              <li key={point.id}>
                <strong>{point.name}</strong>: {point.occupiedCount}
                {point.capacity !== null ? ` / ${point.capacity}` : ""} ocupados
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card">
        <h2>{t("protection.crisisRecent")}</h2>
        <ul className="record-list">
          {log.items.slice(0, 10).map((entry) => (
            <li key={entry.id}>
              <span className="muted">
                {formatDateTime(locale, new Date(entry.createdAt))}
              </span>{" "}
              <strong>{entry.kind}</strong> {entry.body}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
