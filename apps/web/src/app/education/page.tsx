import { getTranslations } from "next-intl/server";
import { EducationEnrolmentForm } from "@/components/verticals-forms";
import { fetchEducationMealsWeek } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function EducationPage() {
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
  const meals = await fetchEducationMealsWeek();
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.educationTitle")}</h1>
        <p>{t("verticals.educationBody")}</p>
      </header>
      <section className="card" aria-labelledby="meals-list">
        <h2 id="meals-list">{t("verticals.mealsTitle")}</h2>
        {meals.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : meals.items.length === 0 ? (
          <p>{t("verticals.mealsEmpty")}</p>
        ) : (
          <ul className="record-list">
            {meals.items.map((m) => (
              <li key={m.id}>
                <strong>
                  {m.school} · {m.mealDate}
                </strong>
                <p>{m.menuText}</p>
                {m.allergenNotes ? <p>{m.allergenNotes}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="enrol-title">
        <h2 id="enrol-title">{t("verticals.enrolTitle")}</h2>
        <EducationEnrolmentForm />
      </section>
    </main>
  );
}
