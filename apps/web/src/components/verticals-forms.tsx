"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type {
  CemeteryPlotSearchResult,
  CultureBookingCreated,
  CultureSpace,
  EducationEnrolmentCreated,
  GrantApplicationCreated,
  HealthCampaign,
  HousingApplicationCreated,
  SocialCaseCreated,
  StallLicenceCreated,
} from "@civitas/contracts";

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

function useFormState<T>() {
  const [done, setDone] = useState<T | null>(null);
  const [error, setError] = useState(false);
  return { done, setDone, error, setError };
}

export function SocialCaseForm() {
  const t = useTranslations();
  const { done, setDone, error, setError } = useFormState<SocialCaseCreated>();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setDone(
        (await postJson("/api/public/social-cases", {
          beneficiaryName: String(f.get("beneficiaryName") ?? ""),
          contactEmail: String(f.get("contactEmail") ?? ""),
          householdSize: Number(f.get("householdSize") ?? 1),
          parish: String(f.get("parish") ?? ""),
          benefitType: String(f.get("benefitType") ?? ""),
          description: String(f.get("description") ?? ""),
        })) as SocialCaseCreated,
      );
    } catch {
      setError(true);
    }
  }
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <p>{t("verticals.socialBody")}</p>
      <label>{t("verticals.beneficiaryName")}<input name="beneficiaryName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="contactEmail" type="email" required /></label>
      <label>{t("verticals.householdSize")}<input name="householdSize" type="number" min="1" max="50" required /></label>
      <label>{t("verticals.parish")}<input name="parish" required /></label>
      <label>{t("verticals.benefitType")}<input name="benefitType" required /></label>
      <label>{t("verticals.description")}<textarea name="description" required minLength={3} rows={4} /></label>
      <button className="button" type="submit">{t("verticals.submit")}</button>
      {done ? <p role="status">{t("verticals.created")} <strong>{done.code}</strong></p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function HousingApplicationForm() {
  const t = useTranslations();
  const { done, setDone, error, setError } = useFormState<HousingApplicationCreated>();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setDone(
        (await postJson("/api/public/housing/applications", {
          applicantName: String(f.get("applicantName") ?? ""),
          email: String(f.get("email") ?? ""),
          householdSize: Number(f.get("householdSize") ?? 1),
          monthlyIncomeCents: Math.round(Number(f.get("monthlyIncome") ?? 0) * 100),
          desiredTypology: String(f.get("desiredTypology") ?? ""),
          notes: String(f.get("notes") ?? "") || undefined,
        })) as HousingApplicationCreated,
      );
    } catch {
      setError(true);
    }
  }
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("verticals.applicantName")}<input name="applicantName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="email" type="email" required /></label>
      <label>{t("verticals.householdSize")}<input name="householdSize" type="number" min="1" max="50" required /></label>
      <label>{t("verticals.monthlyIncome")}<input name="monthlyIncome" type="number" min="0" step="0.01" required /></label>
      <label>{t("verticals.desiredTypology")}<input name="desiredTypology" required placeholder="T2" /></label>
      <label>{t("verticals.notes")}<textarea name="notes" rows={2} /></label>
      <button className="button" type="submit">{t("verticals.submit")}</button>
      {done ? <p role="status">{t("verticals.created")} <strong>{done.code}</strong></p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function EducationEnrolmentForm() {
  const t = useTranslations();
  const { done, setDone, error, setError } = useFormState<EducationEnrolmentCreated>();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setDone(
        (await postJson("/api/public/education/enrolments", {
          childName: String(f.get("childName") ?? ""),
          guardianName: String(f.get("guardianName") ?? ""),
          guardianEmail: String(f.get("guardianEmail") ?? ""),
          school: String(f.get("school") ?? ""),
          level: String(f.get("level") ?? ""),
          mealPlan: f.get("mealPlan") === "on",
          transport: f.get("transport") === "on",
          allergies: String(f.get("allergies") ?? "") || undefined,
          activityName: String(f.get("activityName") ?? "") || undefined,
        })) as EducationEnrolmentCreated,
      );
    } catch {
      setError(true);
    }
  }
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("verticals.childName")}<input name="childName" required minLength={2} /></label>
      <label>{t("verticals.guardianName")}<input name="guardianName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="guardianEmail" type="email" required /></label>
      <label>{t("verticals.school")}<input name="school" required /></label>
      <label>{t("verticals.level")}<input name="level" required /></label>
      <label><input name="mealPlan" type="checkbox" /> {t("verticals.mealPlan")}</label>
      <label><input name="transport" type="checkbox" /> {t("verticals.transport")}</label>
      <label>{t("verticals.allergies")}<input name="allergies" /></label>
      <label>{t("verticals.activityName")}<input name="activityName" /></label>
      <button className="button" type="submit">{t("verticals.submit")}</button>
      {done ? <p role="status">{t("verticals.created")} <strong>{done.code}</strong></p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function CultureBookingForm({ spaces }: { spaces: CultureSpace[] }) {
  const t = useTranslations();
  const { done, setDone, error, setError } = useFormState<CultureBookingCreated>();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setDone(
        (await postJson("/api/public/culture/bookings", {
          spaceId: String(f.get("spaceId") ?? ""),
          citizenName: String(f.get("citizenName") ?? ""),
          citizenEmail: String(f.get("citizenEmail") ?? ""),
          startsAt: new Date(String(f.get("startsAt") ?? "")).toISOString(),
          endsAt: new Date(String(f.get("endsAt") ?? "")).toISOString(),
          purpose: String(f.get("purpose") ?? ""),
        })) as CultureBookingCreated,
      );
    } catch {
      setError(true);
    }
  }
  if (spaces.length === 0) return <p>{t("verticals.noSpaces")}</p>;
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("verticals.space")}
        <select name="spaceId" defaultValue={spaces[0]!.id}>
          {spaces.map((s) => (
            <option key={s.id} value={s.id}>{s.name} — {s.location}</option>
          ))}
        </select>
      </label>
      <label>{t("verticals.applicantName")}<input name="citizenName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="citizenEmail" type="email" required /></label>
      <label>{t("verticals.startsAt")}<input name="startsAt" type="datetime-local" required /></label>
      <label>{t("verticals.endsAt")}<input name="endsAt" type="datetime-local" required /></label>
      <label>{t("verticals.purpose")}<input name="purpose" required minLength={2} /></label>
      <button className="button" type="submit">{t("verticals.book")}</button>
      {done ? <p role="status">{t("verticals.created")} <strong>{done.code}</strong></p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function GrantApplicationForm() {
  const t = useTranslations();
  const { done, setDone, error, setError } = useFormState<GrantApplicationCreated>();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      setDone(
        (await postJson("/api/public/association-grants", {
          associationName: String(f.get("associationName") ?? ""),
          applicantName: String(f.get("applicantName") ?? ""),
          applicantEmail: String(f.get("applicantEmail") ?? ""),
          purpose: String(f.get("purpose") ?? ""),
          amountCents: Math.round(Number(f.get("amount") ?? 0) * 100),
        })) as GrantApplicationCreated,
      );
    } catch {
      setError(true);
    }
  }
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("verticals.associationName")}<input name="associationName" required minLength={2} /></label>
      <label>{t("verticals.applicantName")}<input name="applicantName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="applicantEmail" type="email" required /></label>
      <label>{t("verticals.purpose")}<textarea name="purpose" required minLength={3} rows={3} /></label>
      <label>{t("verticals.amount")}<input name="amount" type="number" min="0.01" step="0.01" required /></label>
      <button className="button" type="submit">{t("verticals.submit")}</button>
      {done ? <p role="status">{t("verticals.created")} <strong>{done.code}</strong></p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function CampaignRegisterForm({ campaigns }: { campaigns: HealthCampaign[] }) {
  const t = useTranslations();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    try {
      await postJson(
        `/api/public/health/campaigns/${String(f.get("campaignId") ?? "")}/register`,
        {
          citizenName: String(f.get("citizenName") ?? ""),
          citizenEmail: String(f.get("citizenEmail") ?? ""),
        },
      );
      setSent(true);
    } catch {
      setError(true);
    }
  }
  if (campaigns.length === 0) return <p>{t("verticals.noCampaigns")}</p>;
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>{t("verticals.campaign")}
        <select name="campaignId" defaultValue={campaigns[0]!.id}>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
      </label>
      <label>{t("verticals.applicantName")}<input name="citizenName" required minLength={2} /></label>
      <label>{t("verticals.email")}<input name="citizenEmail" type="email" required /></label>
      <button className="button" type="submit">{t("verticals.register")}</button>
      {sent ? <p role="status">{t("verticals.registered")}</p> : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </form>
  );
}

export function CemeterySearchForm() {
  const t = useTranslations();
  const [results, setResults] = useState<CemeteryPlotSearchResult[] | null>(null);
  const [error, setError] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    const q = encodeURIComponent(String(f.get("q") ?? ""));
    try {
      const response = await fetch(`/api/public/cemeteries/search?q=${q}`, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error("search failed");
      const body = (await response.json()) as { items: CemeteryPlotSearchResult[] };
      setResults(body.items);
    } catch {
      setError(true);
    }
  }
  return (
    <div>
      <form onSubmit={onSubmit} className="inline-form">
        <label>{t("verticals.cemeteryQuery")}<input name="q" required /></label>
        <button className="button" type="submit">{t("verticals.search")}</button>
      </form>
      {results ? (
        results.length === 0 ? (
          <p>{t("verticals.cemeteryEmpty")}</p>
        ) : (
          <ul className="record-list">
            {results.map((r) => (
              <li key={r.plotRef}>
                <strong>{r.plotRef}</strong> · {r.zone} · {r.kind} · {r.status}
              </li>
            ))}
          </ul>
        )
      ) : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </div>
  );
}

export function StallLicenceVerifyForm() {
  const t = useTranslations();
  const [licence, setLicence] = useState<StallLicenceCreated | null>(null);
  const [error, setError] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const f = new FormData(event.currentTarget);
    const code = encodeURIComponent(String(f.get("code") ?? ""));
    try {
      const response = await fetch(`/api/public/commerce/stall-licences/${code}`, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error("verify failed");
      setLicence((await response.json()) as StallLicenceCreated);
    } catch {
      setError(true);
      setLicence(null);
    }
  }
  return (
    <div>
      <form onSubmit={onSubmit} className="inline-form">
        <label>{t("verticals.licenceCode")}<input name="code" required autoComplete="off" /></label>
        <button className="button-secondary" type="submit">{t("verticals.verify")}</button>
      </form>
      {licence ? (
        <p role="status">
          <strong>{licence.holderName}</strong> · {licence.marketZone} ·{" "}
          {licence.stallNumber} · {licence.startsOn} → {licence.endsOn} · {licence.status}
        </p>
      ) : null}
      {error ? <p className="degraded-note" role="alert">{t("verticals.formError")}</p> : null}
    </div>
  );
}
