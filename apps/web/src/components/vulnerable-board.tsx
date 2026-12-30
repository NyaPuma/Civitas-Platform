"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { VulnerableContact } from "@civitas/contracts";

export function VulnerableBoard({ initialContacts }: { initialContacts: VulnerableContact[] }) {
  const t = useTranslations();
  const [contacts, setContacts] = useState(initialContacts);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/protection/vulnerable?limit=100", { cache: "no-store" });
    if (response.ok) setContacts(((await response.json()) as { items: VulnerableContact[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await fetch("/api/protection/vulnerable", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: String(form.get("displayName") ?? ""),
        parish: String(form.get("parish") ?? "") || undefined,
        contact: String(form.get("contact") ?? ""),
        legalBasis: String(form.get("legalBasis") ?? ""),
        evacuationPlan: String(form.get("evacuationPlan") ?? "") || undefined,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refresh();
  }

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
      <ul className="record-list">
        {contacts.map((contact) => (
          <li key={contact.id}>
            <strong>{contact.displayName}</strong>
            {contact.parish ? <span> · {contact.parish}</span> : null}
            <p><bdi dir="ltr">{contact.contact}</bdi></p>
            <p className="muted">{contact.legalBasis}</p>
            {contact.evacuationPlan ? <p>{contact.evacuationPlan}</p> : null}
          </li>
        ))}
      </ul>
      <form onSubmit={onCreate} className="stack">
        <label>{t("protection.vulnerableName")}<input name="displayName" required /></label>
        <label>{t("protection.vulnerableParish")}<input name="parish" /></label>
        <label>{t("protection.vulnerableContact")}<input name="contact" required /></label>
        <label>{t("protection.vulnerableBasis")}<input name="legalBasis" required /></label>
        <label>{t("protection.vulnerablePlan")}<textarea name="evacuationPlan" rows={3} /></label>
        <button className="button" type="submit">{t("protection.vulnerableCreate")}</button>
      </form>
    </div>
  );
}
