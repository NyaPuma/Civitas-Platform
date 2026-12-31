import { getTranslations } from "next-intl/server";
import { CultureBookingForm } from "@/components/verticals-forms";
import { fetchCultureSpaces, fetchLibraryBooks } from "@/lib/operations";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function CulturePage() {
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
  const [spaces, books] = await Promise.all([
    fetchCultureSpaces(),
    fetchLibraryBooks(),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("verticals.cultureTitle")}</h1>
        <p>{t("verticals.cultureBody")}</p>
      </header>
      <section className="card" aria-labelledby="spaces-list">
        <h2 id="spaces-list">{t("verticals.spacesTitle")}</h2>
        {spaces.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : spaces.items.length === 0 ? (
          <p>{t("verticals.spacesEmpty")}</p>
        ) : (
          <ul className="record-list">
            {spaces.items.map((s) => (
              <li key={s.id}>
                <strong>
                  {s.name} · {s.kind} · {s.capacity}
                </strong>
                <p>{s.location}</p>
              </li>
            ))}
          </ul>
        )}
        <h3>{t("verticals.bookSpaceTitle")}</h3>
        <CultureBookingForm spaces={spaces.items} />
      </section>
      <section className="card" aria-labelledby="books-list">
        <h2 id="books-list">{t("verticals.libraryTitle")}</h2>
        {books.degraded ? (
          <p className="degraded-note" role="alert">
            {t("verticals.unavailable")}
          </p>
        ) : books.items.length === 0 ? (
          <p>{t("verticals.libraryEmpty")}</p>
        ) : (
          <ul className="record-list">
            {books.items.map((b) => (
              <li key={b.id}>
                <strong>
                  {b.title} · {b.author}
                </strong>
                <p>
                  {b.copies - b.loanedOut} / {b.copies}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
