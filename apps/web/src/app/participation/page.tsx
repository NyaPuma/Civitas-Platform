import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { domainLabel } from "@/lib/domain-labels";
import { formatCurrency, formatDate } from "@/lib/format";
import { participationManagementEntries } from "@/lib/navigation";
import { fetchPublicCycles } from "@/lib/participation";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ParticipationPage() {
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
  const { items } = await fetchPublicCycles();
  const management = participationManagementEntries(await getSession());
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.publicInformation")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("participation.title")}
            description={t("participation.body")}
          />
          {items.length === 0 ? (
            <CivicEmptyState title={t("participation.empty")} />
          ) : (
            <CivicRecordList label={t("participation.title")}>
              {items.map((cycle) => (
                <CivicRecordRow
                  key={cycle.id}
                  title={
                    <Link href={`/participation/${cycle.id}`}>
                      {cycle.name}
                    </Link>
                  }
                  stamp={domainLabel(t, "cycleStatus", cycle.status)}
                  metadata={
                    <>
                      {cycle.year} ·{" "}
                      {formatDate(locale, new Date(cycle.submissionOpensAt))} –{" "}
                      {formatDate(locale, new Date(cycle.submissionClosesAt))} ·{" "}
                      {formatCurrency(locale, cycle.budgetCents)}
                    </>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>
        {management.length > 0 ? (
          <section
            className="card edition-block"
            aria-label={t("common.municipalAdministration")}
          >
            <CivicSectionHeader title={t("common.municipalAdministration")} />
            <div className="staff-entries">
              {management.map((entry) => (
                <Link
                  key={entry.href}
                  className="button ghost"
                  href={entry.href}
                >
                  {t(entry.labelKey)}
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </main>
      <CivicMarginRail
        label={t("participation.title")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
        ]}
      />
    </>
  );
}
