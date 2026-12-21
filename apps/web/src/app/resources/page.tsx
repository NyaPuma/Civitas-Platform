import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { ResourceBoard } from "@/components/resource-board";
import { realtimePort } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { fetchResources } from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ResourcesPage() {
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
          <h1>{t("resources.title")}</h1>
          <p>{t("resources.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const resources = await fetchResources(token);
  const lastUpdate = resources
    .map((resource) => resource.updatedAt)
    .sort()
    .at(-1);
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.municipalOperations")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("resources.boardTitle")}
            description={t("resources.boardBody")}
            actions={
              <span className="badge">{domainLabel(t, "role", session.role)}</span>
            }
          />
          <ResourceBoard
            initialResources={resources}
            realtimePort={realtimePort()}
            canWrite={session.permissions.includes("resources:write")}
          />
        </section>
      </main>
      <CivicMarginRail
        label={t("resources.title")}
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
