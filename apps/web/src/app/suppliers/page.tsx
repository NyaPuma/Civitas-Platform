import { getTranslations } from "next-intl/server";
import { SuppliersDirectory } from "@/components/suppliers-directory";
import { fetchPublicBusinessListings } from "@/lib/geospatial";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; parish?: string }>;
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
  const result = await fetchPublicBusinessListings({
    q: params.q,
    category: params.category as never,
    parish: params.parish,
  });
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("suppliers.title")}</h1>
        <p>{t("suppliers.body")}</p>
      </header>
      <section className="card">
        <SuppliersDirectory
          initialListings={result.items}
          initialPagination={result.pagination}
        />
      </section>
    </main>
  );
}
