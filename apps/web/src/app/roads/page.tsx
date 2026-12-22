import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { PublicIncidentRecords } from "@/components/public-incident-records";
import { fetchPublicIncidentPins } from "@/lib/public-incidents";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function RoadsPage() {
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
  return (
    <PublicIncidentRecords
      t={t}
      locale={locale}
      tenantName={tenant.name}
      pins={pins?.filter((pin) => pin.type === "road_closure") ?? null}
      showPlace
      copy={{
        title: t("roads.title"),
        body: t("roads.body"),
        empty: t("roads.empty"),
        mapLink: t("roads.mapLink"),
        railLabel: t("roads.railLabel"),
        listed: t("roads.listed"),
        loadFailed: t("liveMap.loadFailed"),
        issuingAuthority: t("portal.issuingAuthority"),
        updatedAt: (date) => t("liveMap.updatedAt", { date }),
      }}
    />
  );
}
