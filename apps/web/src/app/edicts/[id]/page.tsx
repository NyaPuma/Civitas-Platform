import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { PrintButton } from "@/components/print-button";
import { fetchNoticeCertificate } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function EdictCertificatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
  const certificate = await fetchNoticeCertificate(id);
  if (!certificate) notFound();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <p>
        <Link href="/edicts">{t("edicts.title")}</Link>
      </p>
      <section className="card certificate">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("edicts.certificate")}</h1>
        <h2>{certificate.title}</h2>
        <p>{certificate.body}</p>
        {certificate.affectedArea ? (
          <p>
            <strong>{t("alertBanner.affectedArea")}:</strong> {certificate.affectedArea}
          </p>
        ) : null}
        {certificate.guidance ? (
          <p>
            <strong>{t("alertBanner.guidance")}:</strong> {certificate.guidance}
          </p>
        ) : null}
        {certificate.publishedAt ? (
          <p>
            {t("edicts.publishedAt", {
              date: formatDateTime(locale, new Date(certificate.publishedAt)),
            })}
          </p>
        ) : null}
        <p>
          {t("edicts.archivedAt", {
            date: formatDateTime(locale, new Date(certificate.archivedAt)),
          })}
        </p>
        <p>
          {t("edicts.hash")}: <bdi>{certificate.archiveHash}</bdi>
        </p>
        <p>{t("edicts.frozenNote")}</p>
        <PrintButton label={t("edicts.print")} />
      </section>
    </main>
  );
}
