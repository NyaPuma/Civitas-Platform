import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { fetchPublicJobPostings } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function CareersPage() {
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
  const result = await fetchPublicJobPostings();
  const jobs = result.items;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("careers.title")}</h1>
        <p>{t("careers.body")}</p>
      </header>
      <section>
        {jobs.length === 0 ? (
          <CivicEmptyState title={t("careers.emptyTitle")}>
            <p>{t("careers.emptyBody")}</p>
          </CivicEmptyState>
        ) : (
          <ul className="civic-clean-list">
            {jobs.map((job) => (
              <li key={job.id} className="civic-entry-row">
                <div className="civic-entry-body">
                  <div className="civic-entry-title-row">
                    <Link
                      className="civic-entry-title"
                      href={`/careers/${job.id}`}
                    >
                      {job.title}
                    </Link>
                    <span className="badge">{job.department}</span>
                    <span className="badge">
                      {domainLabel(t, "jobEmploymentType", job.employmentType)}
                    </span>
                  </div>
                  <p>{job.description}</p>
                  <div className="incident-meta">
                    {job.location ? (
                      <span className="muted">
                        {t("careers.location", { location: job.location })}
                      </span>
                    ) : null}
                    <span className="muted">
                      {t("careers.deadline", {
                        date: formatDateTime(
                          locale,
                          new Date(job.applicationDeadline),
                          "UTC",
                        ),
                      })}
                    </span>
                  </div>
                </div>
                <div className="civic-entry-actions">
                  <Link className="button ghost" href={`/careers/${job.id}`}>
                    {t("careers.viewDetails")}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
