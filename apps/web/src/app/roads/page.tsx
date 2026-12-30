import { getLocale, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { DegradedNote } from "@/components/degraded-note";
import { RoadClosuresBoard } from "@/components/road-closures-board";
import { formatDateTime } from "@/lib/format";
import {
  fetchPublicRoadClosures,
  fetchStaffRoadClosures,
} from "@/lib/operations";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function RoadsPage() {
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
  const canWrite = Boolean(session?.permissions.includes("incidents:write"));
  const [publicClosures, staffClosures] = await Promise.all([
    fetchPublicRoadClosures(),
    session && token && canWrite
      ? fetchStaffRoadClosures(token)
      : Promise.resolve({ items: [], degraded: false }),
  ]);
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("roads.title")}</h1>
        <p>{t("roads.body")}</p>
      </header>
      <section className="card">
        {publicClosures.degraded ? <DegradedNote /> : null}
        {publicClosures.items.length === 0 ? (
          <p>{t("roads.empty")}</p>
        ) : (
          <ul className="record-list">
            {publicClosures.items.map((closure) => (
              <li key={closure.id}>
                <strong>{closure.title}</strong> — {closure.streetLabel} ({closure.reason})
                <p>
                  {formatDateTime(locale, new Date(closure.startsAt))} →{" "}
                  {formatDateTime(locale, new Date(closure.endsAt))}
                </p>
                {closure.detourText ? <p>{closure.detourText}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {session && token && canWrite ? (
        <section className="card">
          <h2>{t("protection.closureTitle")}</h2>
          {staffClosures.degraded ? <DegradedNote /> : null}
          <RoadClosuresBoard
            initialClosures={staffClosures.items}
            canWrite={canWrite}
          />
        </section>
      ) : null}
    </main>
  );
}
