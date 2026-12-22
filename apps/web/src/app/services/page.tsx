import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { MUNICIPAL_SERVICES, primaryHref } from "@/lib/municipal-services";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ServicesPage() {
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

  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("services.title")}</h1>
          <p className="muted">{t("services.body")}</p>
        </header>

        {MUNICIPAL_SERVICES.map((service) => {
          const extraRecords = service.records?.slice(1) ?? [];
          return (
            <section className="edition-block" key={service.slug}>
              <h2>
                <Link href={primaryHref(service)}>{t(service.titleKey)}</Link>
                {service.ficha ? (
                  <>
                    {" "}
                    <CivicStatusStamp tone="neutral">
                      {t("services.ficha")}
                    </CivicStatusStamp>
                  </>
                ) : null}
              </h2>
              <p className="muted">{t(service.summaryKey)}</p>
              {service.records ? (
                <p className="edition-links">
                  {extraRecords.map((record) => (
                    <Link key={record.href} href={record.href}>
                      {t(record.labelKey)}
                    </Link>
                  ))}
                  <Link href={`/services/${service.slug}`}>
                    {t("services.details")}
                  </Link>
                </p>
              ) : null}
            </section>
          );
        })}
      </main>
      <CivicMarginRail
        label={t("services.railLabel")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
          {
            label: t("services.listed"),
            value: String(MUNICIPAL_SERVICES.length),
          },
        ]}
      />
    </>
  );
}
