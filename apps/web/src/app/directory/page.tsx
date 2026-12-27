import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { BusinessBoard } from "@/components/business-board";
import { fetchBusinessListings } from "@/lib/geospatial";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function DirectoryPage() {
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
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("directory.title")}</h1>
          <p>{t("directory.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const result = await fetchBusinessListings(token);
  const listings = result.items;
  const lastUpdate = listings.map((l) => l.updatedAt).sort().at(-1);
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("directory.boardTitle")}
            description={t("directory.boardBody")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          <BusinessBoard
            initialListings={listings}
            initialPagination={result.pagination}
            canWrite={session.permissions.includes("support-points:write")}
          />
        </section>
      </main>
      <CivicMarginRail
        label={t("directory.title")}
        entries={[
          { label: t("dashboard.municipality"), value: tenant.name },
          { label: t("fields.role"), value: domainLabel(t, "role", session.role) },
          {
            label: t("dashboard.lastUpdate"),
            value: lastUpdate
              ? t("common.utcDateTime", {
                  date: formatDateTime(locale, new Date(lastUpdate), "UTC"),
                })
              : "—",
          },
        ]}
      />
    </>
  );
}
