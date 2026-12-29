import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { OpenDataDatasetDetail } from "@/components/open-data-dataset-detail";
import { formatDateTime } from "@/lib/format";
import {
  OPEN_DATA_SLUG_PATTERN,
  loadPublicOpenDataDataset,
} from "@/lib/open-data";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

interface DatasetPageProps {
  params: Promise<{ slug: string }>;
}

export default async function OpenDataDatasetPage({
  params,
}: DatasetPageProps) {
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
  const { slug } = await params;
  if (!OPEN_DATA_SLUG_PATTERN.test(slug) || slug.length > 80) notFound();
  const result = await loadPublicOpenDataDataset(slug);
  if (result.kind === "not_found") notFound();
  if (result.kind === "unavailable") {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card empty-state" role="alert">
          <h1>{t("openData.unavailableTitle")}</h1>
          <p>{t("openData.unavailableBody")}</p>
          <Link className="button ghost" href="/open-data">
            {t("openData.backToCatalogue")}
          </Link>
        </section>
      </main>
    );
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("openData.datasetDetail")}</h1>
        <p className="muted">
          {t("openData.lastModified", {
            date: (result.data.modificationDate ?? result.data.publishedAt)
              ? formatDateTime(
                  locale,
                  new Date(
                    (result.data.modificationDate ?? result.data.publishedAt)!,
                  ),
                  "UTC",
                )
              : t("openData.notProvided"),
          })}
        </p>
      </header>
      <OpenDataDatasetDetail dataset={result.data} />
      <p>
        <Link className="button ghost" href="/open-data">
          {t("openData.backToCatalogue")}
        </Link>
      </p>
    </main>
  );
}
