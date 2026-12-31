"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { ServiceRequestStatus } from "@civitas/contracts";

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

interface FormItem {
  id: string;
  serviceKey: string;
  title: string;
  version: number;
  active: boolean;
}
interface RequestItem {
  id: string;
  code: string;
  serviceKey: string;
  subject: string;
  citizenName: string;
  status: string;
}
interface BookingItem {
  id: string;
  code: string;
  citizenName: string;
  startsAt: string;
  status: string;
}
interface ComplaintItem {
  id: string;
  code: string;
  kind: string;
  subject: string;
  organizationalUnit: string;
  status: string;
}

const REQUEST_TRANSITIONS: ServiceRequestStatus[] = [
  "in_review",
  "missing_info",
  "answered",
  "concluded",
  "rejected",
];

export function ServicoBoard({
  canManagePayments,
}: {
  canManagePayments: boolean;
}) {
  const t = useTranslations();
  const [forms, setForms] = useState<FormItem[]>([]);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [complaintMetrics, setComplaintMetrics] =
    useState<{ total: number; byStatus: Record<string, number> } | null>(null);
  const [csatMetrics, setCsatMetrics] = useState<{ total: number; averageScore: number | null } | null>(null);
  const [paymentCreated, setPaymentCreated] = useState<string>("");
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [f, r, b, c, cm, sm] = await Promise.all([
        fetchJson("/api/operations/servico/forms"),
        fetchJson("/api/operations/servico/requests"),
        fetchJson("/api/operations/servico/bookings"),
        fetchJson("/api/operations/servico/complaints"),
        fetchJson("/api/operations/servico/complaints/metrics"),
        fetchJson("/api/operations/servico/csat-metrics"),
      ]);
      setForms((f as { items: FormItem[] }).items);
      setRequests((r as { items: RequestItem[] }).items);
      setBookings((b as { items: BookingItem[] }).items);
      setComplaints((c as { items: ComplaintItem[] }).items);
      setComplaintMetrics(cm as { total: number; byStatus: Record<string, number> });
      setCsatMetrics(sm as { total: number; averageScore: number | null });
    } catch {
      setError(true);
    }
  }, []);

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
      const result = await postJson(url, build(form));
      if (url.endsWith("/servico/payments")) {
        const p = result as { entity: string; reference: string };
        setPaymentCreated(`${p.entity} ${p.reference}`);
      }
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
          {t("servico.formError")}
        </p>
      ) : null}

      <section className="card" aria-labelledby="desk-forms">
        <h2 id="desk-forms">{t("servico.manageForms")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/servico/forms", (f) => {
              let fields: unknown = [];
              try {
                fields = JSON.parse(str(f, "fields") || "[]");
              } catch {
                throw new Error("invalid fields json");
              }
              return {
                serviceKey: str(f, "serviceKey"),
                title: str(f, "title"),
                slaDays: num(f, "slaDays") || 30,
                fields,
              };
            })
          }
        >
          <label>{t("servico.serviceKey")}<input name="serviceKey" required /></label>
          <label>{t("servico.formTitle")}<input name="title" required minLength={3} /></label>
          <label>{t("servico.slaDays")}<input name="slaDays" type="number" min="1" max="365" defaultValue="30" /></label>
          <label>
            {t("servico.fieldsJson")}
            <textarea
              name="fields"
              rows={3}
              defaultValue='[{"key":"notes","label":"Notes","type":"text","required":true}]'
            />
          </label>
          <button className="button" type="submit">{t("servico.create")}</button>
        </form>
        <ul className="record-list">
          {forms.map((f) => (
            <li key={f.id}>
              <strong>{f.serviceKey}</strong> v{f.version} · {f.title} · {f.active ? "✓" : "—"}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="desk-requests">
        <h2 id="desk-requests">{t("servico.manageRequests")}</h2>
        <ul className="record-list">
          {requests.map((r) => (
            <li key={r.id}>
              <strong>{r.code}</strong> · {r.subject} · {r.citizenName} · {r.status}
              <form
                className="inline-form"
                onSubmit={(e) =>
                  void submit(e, `/api/operations/servico/requests/${r.id}/transition`, (f) => ({
                    status: str(f, "status"),
                    answer: str(f, "answer") || undefined,
                    message: str(f, "message") || undefined,
                    deadlineDays: str(f, "deadlineDays") ? num(f, "deadlineDays") : undefined,
                  }))
                }
              >
                <label>
                  {t("servico.transitionStatus")}
                  <select name="status" defaultValue="in_review">
                    {REQUEST_TRANSITIONS.map((s) => (
                      <option key={s} value={s}>
                        {t(`servico.requestStatuses.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>{t("servico.answer")}<input name="answer" /></label>
                <label>{t("servico.message")}<input name="message" /></label>
                <label>{t("servico.deadlineDays")}<input name="deadlineDays" type="number" min="1" max="90" /></label>
                <button className="button-secondary" type="submit">{t("servico.apply")}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="desk-appointments">
        <h2 id="desk-appointments">{t("servico.manageAppointments")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/operations/servico/appointment-services", (f) => ({
              name: str(f, "name"),
              location: str(f, "location"),
              slotMinutes: num(f, "slotMinutes") || 30,
            }))
          }
        >
          <label>{t("servico.appointmentService")}<input name="name" required /></label>
          <label>{t("servico.location")}<input name="location" required /></label>
          <label>{t("servico.slotMinutes")}<input name="slotMinutes" type="number" defaultValue="30" /></label>
          <button className="button" type="submit">{t("servico.create")}</button>
        </form>
        <ul className="record-list">
          {bookings.map((b) => (
            <li key={b.id}>
              <strong>{b.code}</strong> · {b.citizenName} · {b.startsAt} · {b.status}
              <span>
                {" "}
                {(["checked_in", "completed", "no_show", "cancelled"] as const).map((s) => (
                  <button
                    key={s}
                    className="button-secondary"
                    type="button"
                    onClick={() =>
                      void postJson(`/api/operations/servico/bookings/${b.id}/transition`, {
                        status: s,
                      }).then(load).catch(() => setError(true))
                    }
                  >
                    {t(`servico.bookingStatuses.${s}`)}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {canManagePayments ? (
        <section className="card" aria-labelledby="desk-payments">
          <h2 id="desk-payments">{t("servico.managePayments")}</h2>
          <form
            className="inline-form"
            onSubmit={(e) =>
              void submit(e, "/api/operations/servico/payments", (f) => ({
                description: str(f, "description"),
                amountCents: Math.round(num(f, "amountCents") * 100),
                citizenEmail: str(f, "citizenEmail") || undefined,
              }))
            }
          >
            <label>{t("servico.subject")}<input name="description" required minLength={2} /></label>
            <label>{t("servico.amount")}<input name="amountCents" type="number" step="0.01" min="0.01" required /></label>
            <label>{t("servico.email")}<input name="citizenEmail" type="email" /></label>
            <button className="button" type="submit">{t("servico.createPayment")}</button>
          </form>
          {paymentCreated ? (
            <p role="status">
              {t("servico.paymentCreated")} <strong>{paymentCreated}</strong>
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="card" aria-labelledby="desk-complaints">
        <h2 id="desk-complaints">{t("servico.manageComplaints")}</h2>
        {complaintMetrics ? (
          <p>
            {t("servico.complaintMetricsTotal")}: {complaintMetrics.total} ·{" "}
            {Object.entries(complaintMetrics.byStatus)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" · ")}
          </p>
        ) : null}
        <ul className="record-list">
          {complaints.map((c) => (
            <li key={c.id}>
              <strong>{c.code}</strong> · {c.subject} · {c.organizationalUnit} · {c.status}
              <form
                className="inline-form"
                onSubmit={(e) =>
                  void submit(e, `/api/operations/servico/complaints/${c.id}/respond`, (f) => ({
                    status: str(f, "status"),
                    answer: str(f, "answer") || undefined,
                  }))
                }
              >
                <label>
                  {t("servico.transitionStatus")}
                  <select name="status" defaultValue="answered">
                    <option value="in_review">in_review</option>
                    <option value="answered">answered</option>
                    <option value="concluded">concluded</option>
                  </select>
                </label>
                <label>{t("servico.answer")}<input name="answer" /></label>
                <button className="button-secondary" type="submit">{t("servico.apply")}</button>
              </form>
            </li>
          ))}
        </ul>
        {csatMetrics ? (
          <p>
            CSAT: {csatMetrics.total} · {t("servico.csatAverage")}{" "}
            {csatMetrics.averageScore === null ? "—" : csatMetrics.averageScore.toFixed(2)}
          </p>
        ) : null}
      </section>
    </div>
  );
}
