import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { DegradedNote } from "@/components/degraded-note";
import { ServiceStatusBoard } from "@/components/service-status-board";
import { fetchPublicServiceStatus, fetchServiceStatuses } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ServiceStatusPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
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
  const session = await getSession();
  const token = await getAccessToken();
  const canWrite = Boolean(session?.permissions.includes("content:write"));
  const [publicStatus, staffStatus] = await Promise.all([
    fetchPublicServiceStatus(),
    session && token
      ? fetchServiceStatuses(token)
      : Promise.resolve({ items: [], degraded: false }),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("serviceStatus.title")}</h1>
        <p>{t("serviceStatus.body")}</p>
      </header>
      <section className="card">
        {publicStatus.degraded || staffStatus.degraded ? <DegradedNote /> : null}
        {session && token ? (
          <ServiceStatusBoard initialReports={staffStatus.items} canWrite={canWrite} />
        ) : publicStatus.items.length === 0 ? (
          <p>{t("serviceStatus.empty")}</p>
        ) : (
          <ul className="record-list">
            {publicStatus.items.map((item) => (
              <li key={item.serviceKey}>
                <strong>{item.label}</strong> —{" "}
                {t(`serviceStatus.${item.status}` as "serviceStatus.ok")}
                {item.note ? <p>{item.note}</p> : null}
                <p>
                  {t("serviceStatus.updatedAt", {
                    date: formatDateTime(locale, new Date(item.updatedAt)),
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
