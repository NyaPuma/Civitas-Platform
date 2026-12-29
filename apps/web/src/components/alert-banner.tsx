import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { fetchPublicNotices } from "@/lib/content";
import { formatDateTime } from "@/lib/format";

/**
 * Global civil-protection banner: the newest active `danger` notice (if any)
 * with affected area and official guidance, on every page. Renders nothing
 * when there is no active danger notice (or content is unavailable).
 */
export async function AlertBanner() {
  const [publicNotices, localeRaw] = await Promise.all([
    fetchPublicNotices(),
    getLocale(),
  ]);
  const danger = publicNotices.items.find((notice) => notice.severity === "danger");
  if (!danger) return null;
  const t = await getTranslations();
  const locale = localeRaw as LocaleCode;
  return (
    <section className="alert-banner" role="alert">
      <p className="alert-banner-title">{danger.title}</p>
      <p>{danger.body}</p>
      {danger.affectedArea ? (
        <p>
          <strong>{t("alertBanner.affectedArea")}:</strong> {danger.affectedArea}
        </p>
      ) : null}
      {danger.guidance ? (
        <p>
          <strong>{t("alertBanner.guidance")}:</strong> {danger.guidance}
        </p>
      ) : null}
      {danger.publishedAt ? (
        <p className="alert-banner-meta">
          {t("alertBanner.publishedAt", {
            date: formatDateTime(locale, new Date(danger.publishedAt)),
          })}
        </p>
      ) : null}
    </section>
  );
}
