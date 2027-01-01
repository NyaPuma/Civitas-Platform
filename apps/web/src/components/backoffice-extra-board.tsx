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

export function BackofficeExtraBoard({ canAdmin }: { canAdmin: boolean }) {
  const t = useTranslations();
  const [deliveries, setDeliveries] = useState<Item[]>([]);
  const [endpoints, setEndpoints] = useState<Item[]>([]);
  const [licences, setLicences] = useState<Item[]>([]);
  const [enforcement, setEnforcement] = useState<Item[]>([]);
  const [aiSystems, setAiSystems] = useState<Item[]>([]);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [d, l, e, ai] = await Promise.all([
        fetchJson("/api/operations/notifications/deliveries"),
        fetchJson("/api/operations/urbanismo/licences"),
        fetchJson("/api/operations/urbanismo/enforcement"),
        fetchJson("/api/operations/backoffice/ai/systems"),
      ]);
      setDeliveries((d as { items: Item[] }).items);
      setLicences((l as { items: Item[] }).items);
      setEnforcement((e as { items: Item[] }).items);
      setAiSystems((ai as { items: Item[] }).items);
      if (canAdmin) {
        const eps = await fetchJson("/api/operations/webhooks/endpoints");
        setEndpoints((eps as { items: Item[] }).items);
      }
    } catch {
      setError(true);
    }
  }, [canAdmin]);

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
          {t("backoffice.formError")}
        </p>
      ) : null}

      <section className="card" aria-labelledby="bo-notifications">
        <h2 id="bo-notifications">{t("backoffice.notificationsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/notifications/deliveries", (f) => ({
              channel: str(f, "channel"),
              recipient: str(f, "recipient"),
              templateKey: str(f, "templateKey"),
              payload: { message: str(f, "message") },
            }))
          }
        >
          <label>{t("backoffice.channel")}
            <select name="channel" defaultValue="email">
              <option value="email">email</option>
              <option value="sms">sms</option>
              <option value="push">push</option>
              <option value="whatsapp">whatsapp</option>
            </select>
          </label>
          <label>{t("backoffice.recipient")}<input name="recipient" required /></label>
          <label>{t("backoffice.templateKey")}<input name="templateKey" required defaultValue="service_request.message" /></label>
          <label>{t("backoffice.message")}<input name="message" /></label>
          <button className="button" type="submit">{t("backoffice.enqueue")}</button>
        </form>
        <ul className="record-list">
          {deliveries.map((d) => (
            <li key={d.id}>
              <strong>{String(d.templateKey)}</strong> · {String(d.channel)} ·{" "}
              {String(d.recipient)} · {String(d.status)}
            </li>
          ))}
        </ul>
      </section>

      {canAdmin ? (
        <section className="card" aria-labelledby="bo-webhooks">
          <h2 id="bo-webhooks">{t("backoffice.webhooksTitle")}</h2>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              setError(false);
              const f = new FormData(e.currentTarget);
              void postJson("/api/operations/webhooks/endpoints", {
                url: str(f, "url"),
                events: str(f, "events").split(",").map((s) => s.trim()).filter(Boolean),
                description: str(f, "description") || undefined,
              })
                .then((result) => {
                  setWebhookSecret((result as { secret: string }).secret);
                  e.currentTarget.reset();
                  return load();
                })
                .catch(() => setError(true));
            }}
          >
            <label>URL<input name="url" type="url" required /></label>
            <label>{t("backoffice.webhookEvents")}<input name="events" required defaultValue="payment.paid" /></label>
            <label>{t("backoffice.description")}<input name="description" /></label>
            <button className="button" type="submit">{t("backoffice.create")}</button>
          </form>
          {webhookSecret ? (
            <p role="status">
              {t("backoffice.webhookSecretOnce")} <strong>{webhookSecret}</strong>
            </p>
          ) : null}
          <ul className="record-list">
            {endpoints.map((e) => (
              <li key={e.id}>
                <strong>{String(e.url)}</strong> · {String(e.active)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card" aria-labelledby="bo-urbanismo">
        <h2 id="bo-urbanismo">{t("backoffice.urbanismoTitle")}</h2>
        <ul className="record-list">
          {licences.map((l) => (
            <li key={l.id}>
              <strong>{String(l.code)}</strong> · {String(l.kind)} · {String(l.status)} ·{" "}
              {String(l.applicantName)}
              <button
                className="button-secondary"
                type="button"
                onClick={() =>
                  void postJson(`/api/operations/urbanismo/licences/${l.id}/transition`, {
                    status: "approved",
                  }).then(load).catch(() => setError(true))
                }
              >
                {t("backoffice.approveLicence")}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/urbanismo/enforcement", (f) => ({
              title: str(f, "title"),
              description: str(f, "description"),
              address: str(f, "address") || undefined,
              fineCents: str(f, "fine") ? Math.round(num(f, "fine") * 100) : undefined,
            }))
          }
        >
          <label>{t("backoffice.title")}<input name="title" required /></label>
          <label>{t("backoffice.body")}<textarea name="description" required rows={2} /></label>
          <label>{t("backoffice.address")}<input name="address" /></label>
          <label>{t("backoffice.fine")}<input name="fine" type="number" min="0" step="0.01" /></label>
          <button className="button" type="submit">{t("backoffice.createEnforcement")}</button>
        </form>
        <ul className="record-list">
          {enforcement.map((r) => (
            <li key={r.id}>
              <strong>{String(r.code)}</strong> · {String(r.title)} · {String(r.status)}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="bo-ai">
        <h2 id="bo-ai">{t("backoffice.aiTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/backoffice/ai/systems", (f) => ({
              name: str(f, "name"),
              purpose: str(f, "purpose"),
              riskLevel: str(f, "riskLevel"),
              humanReviewRequired: f.get("humanReview") === "on",
              ownerName: str(f, "ownerName"),
            }))
          }
        >
          <label>{t("backoffice.name")}<input name="name" required /></label>
          <label>{t("backoffice.purpose")}<input name="purpose" required /></label>
          <label>{t("backoffice.riskLevel")}
            <select name="riskLevel" defaultValue="low">
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
            </select>
          </label>
          <label><input name="humanReview" type="checkbox" defaultChecked /> {t("backoffice.humanReview")}</label>
          <label>{t("backoffice.ownerName")}<input name="ownerName" required /></label>
          <button className="button" type="submit">{t("backoffice.create")}</button>
        </form>
        <ul className="record-list">
          {aiSystems.map((s) => (
            <li key={s.id}>
              <strong>{String(s.name)}</strong> · {String(s.riskLevel)} · {String(s.status)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
