import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { AlertSubscriptionForm } from "@/components/alert-subscription-form";
import { PublicIncidentRecords } from "@/components/public-incident-records";
import { fetchPublicIncidentPins } from "@/lib/public-incidents";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ unsub?: string }>;
}) {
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
  const pins = await fetchPublicIncidentPins();
  const { unsub } = await searchParams;
  return (
    <PublicIncidentRecords
      t={t}
      locale={locale}
      tenantName={tenant.name}
      pins={pins}
      showPlace={false}
      copy={{
        title: t("alerts.title"),
        body: t("alerts.body"),
        empty: t("alerts.empty"),
        mapLink: t("alerts.mapLink"),
        railLabel: t("alerts.railLabel"),
        listed: t("alerts.listed"),
        loadFailed: t("liveMap.loadFailed"),
        issuingAuthority: t("portal.issuingAuthority"),
        updatedAt: (date) => t("liveMap.updatedAt", { date }),
      }}
      footer={
        <section className="card edition-block">
          <h2>{t("subscriptions.title")}</h2>
          <p className="muted" style={{ marginBlockEnd: "var(--space-4)" }}>
            {t("subscriptions.body")}
          </p>
          <AlertSubscriptionForm initialUnsubscribeToken={unsub} />
        </section>
      }
    />
  );
}
