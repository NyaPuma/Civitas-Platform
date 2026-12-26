import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { fetchPublicJobPosting } from "@/lib/content";
import { formatDateTime } from "@/lib/format";
import { domainLabel } from "@/lib/domain-labels";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CareerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as LocaleCode;
  const tenant = await resolveTenant();
  if (!tenant) {
    notFound();
  }
  const { id } = await params;
  if (!UUID.test(id)) {
    notFound();
  }
  const job = await fetchPublicJobPosting(id);
  if (!job) {
    notFound();
  }
  return (
    <main id="main-content" tabIndex={-1} className="shell narrow">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{job.title}</h1>
        <div className="incident-main">
          <span className="badge">{job.department}</span>
          <span className="badge">
            {domainLabel(t, "jobEmploymentType", job.employmentType)}
          </span>
        </div>
      </header>
      <article className="card stack">
        <section>
          <h2>{t("careers.descriptionHeading")}</h2>
          <p>{job.description}</p>
        </section>
        {job.requirements ? (
          <section>
            <h2>{t("careers.requirementsHeading")}</h2>
            <p>{job.requirements}</p>
          </section>
        ) : null}
        <dl className="incident-meta">
          {job.location ? (
            <div>
              <dt>{t("fields.location")}</dt>
              <dd>{job.location}</dd>
            </div>
          ) : null}
          <div>
            <dt>{t("careers.deadlineLabel")}</dt>
            <dd>
              {formatDateTime(
                locale,
                new Date(job.applicationDeadline),
                "UTC",
              )}
            </dd>
          </div>
        </dl>
      </article>
      <Link className="button ghost" href="/careers">
        {t("careers.backToList")}
      </Link>
    </main>
  );
}
