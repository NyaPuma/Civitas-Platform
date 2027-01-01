"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}
async function postJson(url: string, payload: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`request failed: ${response.status}`);
  return response.json();
}

interface Item {
  id: string;
  [key: string]: unknown;
}

export function VerticalsBoard({ canSensitive }: { canSensitive: boolean }) {
  const t = useTranslations();
  const [social, setSocial] = useState<Item[]>([]);
  const [applications, setApplications] = useState<Item[]>([]);
  const [investors, setInvestors] = useState<Item[]>([]);
  const [error, setError] = useState(false);

  const [socialUnavailable, setSocialUnavailable] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [apps, inv] = await Promise.all([
        fetchJson("/api/operations/verticals/housing/applications"),
        fetchJson("/api/operations/verticals/investors"),
      ]);
      setApplications((apps as { items: Item[] }).items);
      setInvestors((inv as { items: Item[] }).items);
    } catch {
      setError(true);
    }
    if (canSensitive) {
      // Social cases need FIELD_ENCRYPTION_KEY_BASE64; its absence (503)
      // must not blank the rest of the board.
      try {
        const cases = await fetchJson("/api/operations/verticals/social-cases");
        setSocial((cases as { items: Item[] }).items);
        setSocialUnavailable(false);
      } catch {
        setSocialUnavailable(true);
      }
    }
  }, [canSensitive]);

  useEffect(() => {
    void load();
  }, [load]);

  const str = (f: FormData, k: string) => String(f.get(k) ?? "");
  const num = (f: FormData, k: string) => Number(String(f.get(k) ?? 0));

  async function submit(
    event: FormEvent<HTMLFormElement>,
    url: string,
    build: (f: FormData) => unknown,
  ) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    try {
      await postJson(url, build(form));
      event.currentTarget.reset();
      await load();
    } catch {
      setError(true);
    }
  }

  return (
    <div>
      {error ? (
        <p className="degraded-note" role="alert">
          {t("verticals.formError")}
        </p>
      ) : null}

      {canSensitive ? (
        <section className="card" aria-labelledby="vert-social">
          <h2 id="vert-social">{t("verticals.manageSocial")}</h2>
          {socialUnavailable ? (
            <p className="degraded-note" role="alert">
              {t("verticals.unavailable")}
            </p>
          ) : null}
          <ul className="record-list">
            {social.map((c) => (
              <li key={c.id}>
                <strong>{String(c.code)}</strong> · {String(c.beneficiaryName)} ·{" "}
                {String(c.benefitType)} · {String(c.status)}
                <p>{String(c.description)}</p>
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/operations/verticals/social-cases/${c.id}/transition`, {
                      status: "approved",
                    }).then(load).catch(() => setError(true))
                  }
                >
                  {t("verticals.approve")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card" aria-labelledby="vert-housing">
        <h2 id="vert-housing">{t("verticals.manageHousing")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/housing/properties", (f) => ({
              reference: str(f, "reference"),
              typology: str(f, "typology"),
              parish: str(f, "parish"),
              address: str(f, "address"),
              monthlyRentCents: Math.round(num(f, "monthlyRent") * 100),
            }))
          }
        >
          <label>{t("verticals.reference")}<input name="reference" required /></label>
          <label>{t("verticals.typology")}<input name="typology" required placeholder="T2" /></label>
          <label>{t("verticals.parish")}<input name="parish" required /></label>
          <label>{t("verticals.address")}<input name="address" required /></label>
          <label>{t("verticals.monthlyRent")}<input name="monthlyRent" type="number" min="0" step="0.01" required /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <ul className="record-list">
          {applications.map((a) => (
            <li key={a.id}>
              <strong>{String(a.code)}</strong> · {String(a.applicantName)} ·{" "}
              {String(a.status)}
              <button
                className="button-secondary"
                type="button"
                onClick={() =>
                  void postJson(`/api/operations/verticals/housing/applications/${a.id}/transition`, {
                    status: "waiting",
                  }).then(load).catch(() => setError(true))
                }
              >
                {t("verticals.waitlist")}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="vert-education">
        <h2 id="vert-education">{t("verticals.manageEducation")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/education/meals", (f) => ({
              school: str(f, "school"),
              mealDate: str(f, "mealDate"),
              menuText: str(f, "menuText"),
              allergenNotes: str(f, "allergenNotes") || undefined,
            }))
          }
        >
          <label>{t("verticals.school")}<input name="school" required /></label>
          <label>{t("verticals.mealDate")}<input name="mealDate" type="date" required /></label>
          <label>{t("verticals.menuText")}<input name="menuText" required /></label>
          <label>{t("verticals.allergies")}<input name="allergenNotes" /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
      </section>

      <section className="card" aria-labelledby="vert-culture">
        <h2 id="vert-culture">{t("verticals.manageCulture")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/culture/spaces", (f) => ({
              name: str(f, "name"),
              kind: str(f, "kind"),
              capacity: num(f, "capacity"),
              location: str(f, "location"),
            }))
          }
        >
          <label>{t("verticals.space")}<input name="name" required /></label>
          <label>{t("verticals.spaceKind")}
            <select name="kind" defaultValue="other">
              <option value="library">library</option>
              <option value="theatre">theatre</option>
              <option value="sports">sports</option>
              <option value="other">other</option>
            </select>
          </label>
          <label>{t("verticals.capacity")}<input name="capacity" type="number" min="1" required /></label>
          <label>{t("verticals.location")}<input name="location" required /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/library/books", (f) => ({
              title: str(f, "title"),
              author: str(f, "author"),
              isbn: str(f, "isbn") || undefined,
              copies: num(f, "copies") || 1,
            }))
          }
        >
          <label>{t("verticals.bookTitle")}<input name="title" required /></label>
          <label>{t("verticals.bookAuthor")}<input name="author" required /></label>
          <label>ISBN<input name="isbn" /></label>
          <label>{t("verticals.copies")}<input name="copies" type="number" min="1" defaultValue="1" /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
      </section>

      <section className="card" aria-labelledby="vert-misc">
        <h2 id="vert-misc">{t("verticals.manageMisc")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/associations", (f) => ({
              name: str(f, "name"),
              kind: str(f, "kind"),
              parish: str(f, "parish"),
              contactEmail: str(f, "contactEmail"),
              description: str(f, "description"),
            }))
          }
        >
          <label>{t("verticals.associationName")}<input name="name" required /></label>
          <label>{t("verticals.spaceKind")}<input name="kind" required /></label>
          <label>{t("verticals.parish")}<input name="parish" required /></label>
          <label>{t("verticals.email")}<input name="contactEmail" type="email" required /></label>
          <label>{t("verticals.description")}<input name="description" /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/health/pharmacy-duty", (f) => ({
              pharmacyName: str(f, "pharmacyName"),
              address: str(f, "address"),
              parish: str(f, "parish"),
              phone: str(f, "phone") || undefined,
              dutyDate: str(f, "dutyDate"),
            }))
          }
        >
          <label>{t("verticals.pharmacyName")}<input name="pharmacyName" required /></label>
          <label>{t("verticals.address")}<input name="address" required /></label>
          <label>{t("verticals.parish")}<input name="parish" required /></label>
          <label>{t("verticals.phone")}<input name="phone" /></label>
          <label>{t("verticals.dutyDate")}<input name="dutyDate" type="date" required /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/tourism/routes", (f) => ({
              title: str(f, "title"),
              description: str(f, "description"),
              parish: str(f, "parish"),
              distanceMetres: num(f, "distanceMetres"),
              durationMinutes: num(f, "durationMinutes"),
              gpxText: str(f, "gpxText"),
            }))
          }
        >
          <label>{t("verticals.routeTitle")}<input name="title" required /></label>
          <label>{t("verticals.parish")}<input name="parish" required /></label>
          <label>{t("verticals.distanceMetres")}<input name="distanceMetres" type="number" min="1" required /></label>
          <label>{t("verticals.durationMinutes")}<input name="durationMinutes" type="number" min="1" required /></label>
          <label>{t("verticals.gpxText")}<textarea name="gpxText" required rows={3} /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/cemeteries/plots", (f) => ({
              plotRef: str(f, "plotRef"),
              zone: str(f, "zone"),
              kind: str(f, "kind"),
              deceasedName: str(f, "deceasedName") || undefined,
              holderName: str(f, "holderName") || undefined,
            }))
          }
        >
          <label>{t("verticals.plotRef")}<input name="plotRef" required /></label>
          <label>{t("verticals.zone")}<input name="zone" required /></label>
          <label>{t("verticals.spaceKind")}
            <select name="kind" defaultValue="grave">
              <option value="grave">grave</option>
              <option value="mausoleum">mausoleum</option>
              <option value="niche">niche</option>
            </select>
          </label>
          <label>{t("verticals.deceasedName")}<input name="deceasedName" /></label>
          <label>{t("verticals.holderName")}<input name="holderName" /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/commerce/stall-licences", (f) => ({
              holderName: str(f, "holderName"),
              marketZone: str(f, "marketZone"),
              stallNumber: str(f, "stallNumber"),
              startsOn: str(f, "startsOn"),
              endsOn: str(f, "endsOn"),
            }))
          }
        >
          <label>{t("verticals.holderName")}<input name="holderName" required /></label>
          <label>{t("verticals.marketZone")}<input name="marketZone" required /></label>
          <label>{t("verticals.stallNumber")}<input name="stallNumber" required /></label>
          <label>{t("verticals.startsOn")}<input name="startsOn" type="date" required /></label>
          <label>{t("verticals.endsOn")}<input name="endsOn" type="date" required /></label>
          <button className="button" type="submit">{t("verticals.createLicence")}</button>
        </form>
      </section>

      <section className="card" aria-labelledby="vert-investors">
        <h2 id="vert-investors">{t("verticals.manageInvestors")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/verticals/investors", (f) => ({
              companyName: str(f, "companyName"),
              contactName: str(f, "contactName"),
              contactEmail: str(f, "contactEmail"),
              sector: str(f, "sector"),
              zoneInterest: str(f, "zoneInterest") || undefined,
              notes: str(f, "notes") || undefined,
            }))
          }
        >
          <label>{t("verticals.companyName")}<input name="companyName" required /></label>
          <label>{t("verticals.applicantName")}<input name="contactName" required /></label>
          <label>{t("verticals.email")}<input name="contactEmail" type="email" required /></label>
          <label>{t("verticals.sector")}<input name="sector" required /></label>
          <label>{t("verticals.zone")}<input name="zoneInterest" /></label>
          <button className="button" type="submit">{t("verticals.create")}</button>
        </form>
        <ul className="record-list">
          {investors.map((i) => (
            <li key={i.id}>
              <strong>{String(i.companyName)}</strong> · {String(i.sector)} ·{" "}
              {String(i.status)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
