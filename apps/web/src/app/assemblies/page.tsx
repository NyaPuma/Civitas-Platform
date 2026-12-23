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
import { formatDate } from "@/lib/format";
import { fetchPublicAssemblies } from "@/lib/participation";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AssembliesPage() {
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
  const { items } = await fetchPublicAssemblies();
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{t("common.publicInformation")}</p>
          <h1>{tenant.name}</h1>
        </header>
        <section className="card">
          <CivicSectionHeader
            title={t("assemblies.title")}
            description={t("assemblies.body")}
          />
          {items.length === 0 ? (
            <CivicEmptyState title={t("assemblies.empty")} />
          ) : (
            <CivicRecordList label={t("assemblies.title")}>
              {items.map((meeting) => (
                <CivicRecordRow
                  key={meeting.id}
                  title={
                    <Link href={`/assemblies/${meeting.id}`}>
                      {meeting.title}
                    </Link>
                  }
                  stamp={domainLabel(t, "meetingStatus", meeting.status)}
                  metadata={
                    <>
                      {domainLabel(t, "meetingType", meeting.type)} ·{" "}
                      {formatDate(locale, new Date(meeting.startsAt))}
                      {meeting.location ? ` · ${meeting.location}` : ""}
                    </>
                  }
                />
              ))}
            </CivicRecordList>
          )}
        </section>
      </main>
      <CivicMarginRail
        label={t("assemblies.title")}
        entries={[
          { label: t("portal.issuingAuthority"), value: tenant.name },
        ]}
      />
    </>
  );
}
