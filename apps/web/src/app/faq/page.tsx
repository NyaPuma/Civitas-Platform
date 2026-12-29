import { getTranslations } from "next-intl/server";
import { FaqBoard } from "@/components/faq-board";
import { DegradedNote } from "@/components/degraded-note";
import { fetchFaqs, fetchPublicFaqs } from "@/lib/content";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function FaqPage() {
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
  const session = await getSession();
  const token = await getAccessToken();
  const canWrite = Boolean(session?.permissions.includes("content:write"));
  const [publicFaqs, staffFaqs] = await Promise.all([
    fetchPublicFaqs(),
    session && token
      ? fetchFaqs(token)
      : Promise.resolve({ items: [], degraded: false }),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("faq.title")}</h1>
        <p>{t("faq.body")}</p>
      </header>
      <section className="card">
        {publicFaqs.degraded || staffFaqs.degraded ? <DegradedNote /> : null}
        {session && token ? (
          <FaqBoard initialFaqs={staffFaqs.items} canWrite={canWrite} />
        ) : publicFaqs.items.length === 0 ? (
          <p>{t("faq.empty")}</p>
        ) : (
          <ul className="record-list">
            {publicFaqs.items.map((faq) => (
              <li key={faq.id}>
                <strong>{faq.question}</strong>
                <p>{faq.answer}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
