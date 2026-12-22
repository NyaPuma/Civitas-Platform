import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { getMunicipalService } from "@/lib/municipal-services";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ServicePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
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

  const service = getMunicipalService(slug);
  if (!service) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <h1>{t("services.unavailableTitle")}</h1>
          <p>{t("services.unavailableBody")}</p>
          <p>
            <Link className="button" href="/services">
              {t("services.back")}
            </Link>
          </p>
        </section>
      </main>
    );
  }

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <p>
          <Link href="/services">{t("services.back")}</Link>
        </p>
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t(service.titleKey)}</h1>
          <p>
            <CivicStatusStamp tone="info">
              {t(`services.pulse.${service.pulseCategory}`)}
            </CivicStatusStamp>
          </p>
        </header>

        {service.records ? (
          <section className="edition-block">
            <h2>{t("services.openRecords")}</h2>
            <CivicRecordList>
              {service.records.map((record) => (
                <CivicRecordRow
                  key={record.href}
                  title={<Link href={record.href}>{t(record.labelKey)}</Link>}
                />
              ))}
            </CivicRecordList>
          </section>
        ) : (
          <section className="edition-block">
            <h2>{t("services.whatTitle")}</h2>
            <p>{t(service.summaryKey)}</p>
            <h2>{t("services.todayTitle")}</h2>
            <p>{t(service.ficha.todayKey)}</p>
            <p className="edition-links">
              <Link href="/">{t("nav.home")}</Link>
            </p>
          </section>
        )}
      </main>
      <CivicMarginRail
        label={t("services.railLabel")}
        entries={[{ label: t("portal.issuingAuthority"), value: tenant.name }]}
      />
    </>
  );
}
