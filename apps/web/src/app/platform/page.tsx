import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { PlatformTenantBoard } from "@/components/platform-tenant-board";
import { formatNumber } from "@/lib/format";
import { fetchPlatformTenants } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

export default async function PlatformPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("platform.title")}</h1>
          <p>{t("platform.signInPrompt")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.platformAdmin) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("platform.title")}</h1>
          <p>{t("platform.restricted")}</p>
          <Link className="button ghost" href="/workspace">
            {t("common.backToDashboard")}
          </Link>
        </section>
      </main>
    );
  }
  const tenants = await fetchPlatformTenants(token);
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.platformAdministration")}</p>
          <h1>{t("platform.municipalitiesTitle")}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("platform.lifecycleTitle")}
            description={t("platform.lifecycleBody")}
            actions={<span className="badge">{t("platform.adminBadge")}</span>}
          />
          <PlatformTenantBoard initialTenants={tenants} />
        </section>
      </main>
      <CivicMarginRail
        label={t("platform.title")}
        entries={[
          { label: t("fields.role"), value: domainLabel(t, "role", session.role) },
          { label: t("platform.adminBadge"), value: session.email },
          {
            label: t("platform.municipalitiesTitle"),
            value: formatNumber(locale, tenants.length),
          },
        ]}
      />
    </>
  );
}
