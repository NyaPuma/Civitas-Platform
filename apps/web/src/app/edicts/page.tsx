import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { DegradedNote } from "@/components/degraded-note";
import { fetchPublicNoticeArchive } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function EdictsPage() {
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
  const archive = await fetchPublicNoticeArchive();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("edicts.title")}</h1>
        <p>{t("edicts.body")}</p>
      </header>
      <section className="card">
        {archive.degraded ? <DegradedNote /> : null}
        {archive.items.length === 0 ? (
          <p>{t("edicts.empty")}</p>
        ) : (
          <ul className="record-list">
            {archive.items.map((item) => (
              <li key={item.id}>
                <Link href={`/edicts/${item.id}`}>{item.title}</Link>
                <p>
                  {item.publishedAt
                    ? t("edicts.publishedAt", {
                        date: formatDateTime(locale, new Date(item.publishedAt)),
                      })
                    : null}{" "}
                  {t("edicts.archivedAt", {
                    date: formatDateTime(locale, new Date(item.archivedAt)),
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
