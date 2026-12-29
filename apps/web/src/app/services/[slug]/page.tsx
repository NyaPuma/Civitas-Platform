import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicStatusStamp } from "@/components/civic/civic-status-stamp";
import { ServiceDirectoryBoard } from "@/components/service-directory-board";
import { fetchPublicServiceDirectory, fetchServiceDirectory } from "@/lib/content";
import { getMunicipalService } from "@/lib/municipal-services";
import { getAccessToken, getSession } from "@/lib/session";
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
    // A slug outside the municipal directory is a real 404, not a soft-200.
    notFound();
  }
  const session = await getSession();
  const token = await getAccessToken();
  const canWrite = Boolean(session?.permissions.includes("content:write"));
  const [publicDirectory, staffDirectory] = await Promise.all([
    fetchPublicServiceDirectory(),
    session && token
      ? fetchServiceDirectory(token)
      : Promise.resolve({ items: [] }),
  ]);
  const entry = publicDirectory.items.find((item) => item.serviceKey === slug);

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
      {entry && (entry.requirements || entry.feeText || entry.deadlineText || entry.hoursText || entry.submissionHref) ? (
        <section className="edition-block">
          <h2>{t("services.directoryTitle")}</h2>
          {entry.requirements ? (
            <p><strong>{t("services.requirements")}:</strong> {entry.requirements}</p>
          ) : null}
          {entry.feeText ? (
            <p><strong>{t("services.fees")}:</strong> {entry.feeText}</p>
          ) : null}
          {entry.deadlineText ? (
            <p><strong>{t("services.deadlines")}:</strong> {entry.deadlineText}</p>
          ) : null}
          {entry.hoursText ? (
            <p><strong>{t("services.hours")}:</strong> {entry.hoursText}</p>
          ) : null}
          {entry.submissionHref?.startsWith("/") ? (
            <p>
              <Link className="button" href={entry.submissionHref}>
                {t("services.submit")}
              </Link>
            </p>
          ) : null}
        </section>
      ) : null}
      {canWrite ? (
        <section className="edition-block">
          <h2>{t("services.directoryManage")}</h2>
          <ServiceDirectoryBoard initialEntries={staffDirectory.items} />
        </section>
      ) : null}
      <CivicMarginRail
        label={t("services.railLabel")}
        entries={[{ label: t("portal.issuingAuthority"), value: tenant.name }]}
      />
    </>
  );
}
