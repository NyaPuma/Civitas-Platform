import { getTranslations } from "next-intl/server";
import type { OpenDataPublicDatasetListResponse } from "@civitas/contracts";
import { OpenDataCatalogue } from "@/components/open-data-catalogue";
import { loadPublicOpenDataDatasets } from "@/lib/open-data";
import {
  parsePublicOpenDataQuery,
  type OpenDataPublicListQueryInput,
  type OpenDataResult,
} from "@/lib/open-data-client";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function OpenDataPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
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
  const params = await searchParams;
  const parsed = parsePublicOpenDataQuery(params);
  const query: OpenDataPublicListQueryInput = parsed.success ? parsed.data : {};
  const result: OpenDataResult<OpenDataPublicDatasetListResponse> =
    parsed.success
      ? await loadPublicOpenDataDatasets(parsed.data)
      : { kind: "unavailable", status: 400 };
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("openData.title")}</h1>
        <p>{t("openData.body")}</p>
      </header>
      <section className="card" aria-label={t("openData.title")}>
        <OpenDataCatalogue initialResult={result} initialQuery={query} />
      </section>
    </main>
  );
}
