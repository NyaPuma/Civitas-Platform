import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import {
  InformationRequestForm,
  WhistleblowingForm,
} from "@/components/rights-forms";
import { formatCurrency, formatDate, formatNumber } from "@/lib/format";
import { fetchPublicTransparency } from "@/lib/participation";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TransparencyPage() {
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
  const result = await fetchPublicTransparency();
  const data = result.data;
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("transparency.title")}</h1>
        <p>{t("transparency.body")}</p>
      </header>

      {result.degraded || !data ? (
        <section className="card">
          <p className="degraded-note" role="alert">
            {t("transparency.unavailable")}
          </p>
        </section>
      ) : (
        <>
          <section className="card" aria-labelledby="contracts-heading">
            <h2 id="contracts-heading">{t("transparency.contractsTitle")}</h2>
            {data.contracts.length === 0 ? (
              <p>{t("transparency.contractsEmpty")}</p>
            ) : (
              <ul className="record-list">
                {data.contracts.map((contract) => (
                  <li key={contract.id}>
                    <strong>{contract.title}</strong>
                    <p>
                      {contract.contractorName} · {contract.procedureType} ·{" "}
                      {formatCurrency(locale, contract.amountCents)} ·{" "}
                      {t(`transparency.contractStatuses.${contract.status}`)}
                    </p>
                    {contract.notice ? <p>{contract.notice}</p> : null}
                    {contract.baseUrl ? (
                      <p>
                        <a href={contract.baseUrl} rel="noreferrer">
                          {t("transparency.contractBaseLink")}
                        </a>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="kpis-heading">
            <h2 id="kpis-heading">{t("transparency.kpisTitle")}</h2>
            {data.indicators.length === 0 ? (
              <p>{t("transparency.kpisEmpty")}</p>
            ) : (
              <ul className="record-list">
                {data.indicators.map((indicator) => (
                  <li key={indicator.id}>
                    <strong>
                      {indicator.name} ({indicator.code})
                    </strong>
                    <p>
                      {indicator.sdgGoal
                        ? `${t("transparency.sdgLabel")} ${indicator.sdgGoal} · `
                        : ""}
                      {indicator.targetValue !== null
                        ? `${t("transparency.targetLabel")} ${formatNumber(locale, indicator.targetValue)} ${indicator.unit}`
                        : indicator.unit}
                    </p>
                    {indicator.values.length > 0 ? (
                      <p>
                        {indicator.values
                          .map(
                            (v) =>
                              `${v.periodLabel}: ${formatNumber(locale, v.value)} ${indicator.unit}`,
                          )
                          .join(" · ")}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="projects-heading">
            <h2 id="projects-heading">{t("transparency.projectsTitle")}</h2>
            {data.projects.length === 0 ? (
              <p>{t("transparency.projectsEmpty")}</p>
            ) : (
              <ul className="record-list">
                {data.projects.map((project) => (
                  <li key={project.id}>
                    <strong>{project.title}</strong>
                    <p>
                      {project.description} ·{" "}
                      {t(`transparency.projectStatuses.${project.status}`)} ·{" "}
                      {formatCurrency(locale, project.executedCents)} /{" "}
                      {formatCurrency(locale, project.budgetCents)}
                      {project.parish ? ` · ${project.parish}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="card" aria-labelledby="rights-heading">
        <h2 id="rights-heading">{t("transparency.rightsTitle")}</h2>
        <p>{t("transparency.rightsBody")}</p>
        <h3>{t("transparency.whistleblowingTitle")}</h3>
        <WhistleblowingForm />
        <h3>{t("transparency.ladaTitle")}</h3>
        <InformationRequestForm />
        <p className="muted">
          {t("transparency.updatedNote")} {formatDate(locale, new Date())}
        </p>
      </section>
    </main>
  );
}
