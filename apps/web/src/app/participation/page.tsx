import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import {
  CivicRecordList,
  CivicRecordRow,
} from "@/components/civic/civic-record-list";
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
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("participation.title")}</h1>
          <p className="edition-subtitle">{t("participation.body")}</p>
        </header>
        {management.length > 0 ? (
          <nav
            className="staff-entries"
            aria-label={t("common.municipalAdministration")}
            style={{ marginBlockStart: 0, marginBlockEnd: "var(--space-5)" }}
          >
            {management.map((entry) => (
              <Link
                key={entry.href}
                className="button ghost"
                href={entry.href}
              >
                {t(entry.labelKey)}
              </Link>
            ))}
          </nav>
        ) : null}
        <section>
          {items.length === 0 ? (
            <CivicEmptyState title={t("participation.empty")} />
          ) : (
            <CivicRecordList label={t("participation.title")}>
              {items.slice(0, 12).map((cycle) => (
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
