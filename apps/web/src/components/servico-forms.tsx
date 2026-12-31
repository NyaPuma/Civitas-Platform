"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  COMPLAINT_KINDS,
  type AppointmentBookingCreated,
  type AppointmentService,
  type ComplaintCreated,
  type PaymentReference,
  type ServiceForm,
  type ServiceRequestCreated,
  type ServiceRequestStatusResult,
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

export function ServiceRequestForm({ forms }: { forms: ServiceForm[] }) {
  const t = useTranslations();
  const [formKey, setFormKey] = useState(forms[0]?.serviceKey ?? "");
  const [created, setCreated] = useState<ServiceRequestCreated | null>(null);
  const [error, setError] = useState(false);
  const form = forms.find((f) => f.serviceKey === formKey) ?? forms[0];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    setError(false);
    const data = new FormData(event.currentTarget);
    const answers: Record<string, unknown> = {};
    for (const field of form.fields) {
      const raw = data.get(field.key);
      if (field.type === "number") answers[field.key] = Number(raw);
      else if (field.type === "checkbox") answers[field.key] = raw === "on";
      else answers[field.key] = String(raw ?? "");
    }
    try {
      const result = (await postJson("/api/public/servico/requests", {
        serviceKey: form.serviceKey,
        citizenName: String(data.get("citizenName") ?? ""),
        citizenEmail: String(data.get("citizenEmail") ?? ""),
        subject: String(data.get("subject") ?? ""),
        answers,
      })) as ServiceRequestCreated;
      setCreated(result);
    } catch {
      setError(true);
    }
  }

  if (!form) return <p>{t("servico.noForms")}</p>;
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>
        {t("servico.form")}
        <select
          value={form.serviceKey}
          onChange={(e) => setFormKey(e.target.value)}
          aria-label={t("servico.form")}
        >
          {forms.map((f) => (
            <option key={f.serviceKey} value={f.serviceKey}>
              {f.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("servico.name")}
        <input name="citizenName" required minLength={2} />
      </label>
      <label>
        {t("servico.email")}
        <input name="citizenEmail" type="email" required />
      </label>
      <label>
        {t("servico.subject")}
        <input name="subject" required minLength={3} />
      </label>
      {form.fields.map((field) => (
        <label key={field.key}>
          {field.label}
          {field.type === "textarea" ? (
            <textarea name={field.key} required={field.required} rows={3} />
          ) : field.type === "select" ? (
            <select name={field.key} required={field.required} defaultValue="">
              <option value="" disabled>
                —
              </option>
              {(field.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : field.type === "checkbox" ? (
            <input name={field.key} type="checkbox" required={field.required} />
          ) : (
            <input
              name={field.key}
              type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
              required={field.required}
              step={field.type === "number" ? "any" : undefined}
            />
          )}
        </label>
      ))}
      <button className="button" type="submit">
        {t("servico.submit")}
      </button>
      {created ? (
        <p role="status">
          {t("servico.created")} <strong>{created.code}</strong>{" "}
          {t("servico.keepCode")}
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </form>
  );
}

export function RequestTrackingForm() {
  const t = useTranslations();
  const [status, setStatus] = useState<ServiceRequestStatusResult | null>(null);
  const [credentials, setCredentials] = useState({ code: "", email: "" });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);

  async function onLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "");
    const email = String(data.get("email") ?? "");
    setCredentials({ code, email });
    try {
      const result = (await postJson("/api/public/servico/requests/status", {
        code,
        email,
      })) as ServiceRequestStatusResult;
      setStatus(result);
    } catch {
      setError(true);
      setStatus(null);
    }
  }

  async function onReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    try {
      await postJson("/api/public/servico/requests/messages", {
        code: credentials.code,
        email: credentials.email,
        body: String(data.get("body") ?? ""),
      });
      setSent(true);
      event.currentTarget.reset();
    } catch {
      setError(true);
    }
  }

  return (
    <div>
      <form onSubmit={onLookup} className="inline-form">
        <label>
          {t("servico.code")}
          <input name="code" required autoComplete="off" />
        </label>
        <label>
          {t("servico.email")}
          <input name="email" type="email" required />
        </label>
        <button className="button" type="submit">
          {t("servico.track")}
        </button>
      </form>
      {status ? (
        <div>
          <p role="status">
            <strong>{status.subject}</strong> ·{" "}
            {t(`servico.requestStatuses.${status.status}`)} · {t("servico.deadline")}{" "}
            {status.legalDeadlineAt}
          </p>
          {status.answer ? <p>{status.answer}</p> : null}
          <ul className="record-list">
            {status.messages.map((message) => (
              <li key={message.id}>
                <strong>{t(`servico.authors.${message.authorKind}`)}</strong>:{" "}
                {message.body}
                {message.deadlineAt
                  ? ` (${t("servico.deadline")} ${message.deadlineAt})`
                  : ""}
              </li>
            ))}
          </ul>
          <form onSubmit={onReply} className="inline-form">
            <label>
              {t("servico.reply")}
              <textarea name="body" required minLength={1} rows={3} />
            </label>
            <button className="button-secondary" type="submit">
              {t("servico.sendReply")}
            </button>
          </form>
          {sent ? <p role="status">{t("servico.replySent")}</p> : null}
        </div>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </div>
  );
}

export function AppointmentBookingForm({
  services,
}: {
  services: AppointmentService[];
}) {
  const t = useTranslations();
  const [created, setCreated] = useState<AppointmentBookingCreated | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/appointments", {
        serviceId: String(data.get("serviceId") ?? ""),
        citizenName: String(data.get("citizenName") ?? ""),
        citizenEmail: String(data.get("citizenEmail") ?? ""),
        startsAt: new Date(String(data.get("startsAt") ?? "")).toISOString(),
      })) as AppointmentBookingCreated;
      setCreated(result);
    } catch {
      setError(true);
    }
  }

  if (services.length === 0) return <p>{t("servico.noAppointmentServices")}</p>;
  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>
        {t("servico.appointmentService")}
        <select name="serviceId" defaultValue={services[0]!.id}>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.location} ({s.slotMinutes} min)
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("servico.name")}
        <input name="citizenName" required minLength={2} />
      </label>
      <label>
        {t("servico.email")}
        <input name="citizenEmail" type="email" required />
      </label>
      <label>
        {t("servico.startsAt")}
        <input name="startsAt" type="datetime-local" required />
      </label>
      <button className="button" type="submit">
        {t("servico.book")}
      </button>
      {created ? (
        <p role="status">
          {t("servico.booked")} <strong>{created.code}</strong> · {created.startsAt}
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </form>
  );
}

export function ComplaintForm() {
  const t = useTranslations();
  const [created, setCreated] = useState<ComplaintCreated | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/complaints", {
        kind: String(data.get("kind") ?? "complaint"),
        subject: String(data.get("subject") ?? ""),
        body: String(data.get("body") ?? ""),
        organizationalUnit: String(data.get("organizationalUnit") ?? ""),
        citizenName: String(data.get("citizenName") ?? "") || undefined,
        citizenEmail: String(data.get("citizenEmail") ?? "") || undefined,
      })) as ComplaintCreated;
      setCreated(result);
    } catch {
      setError(true);
    }
  }

  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>
        {t("servico.complaintKind")}
        <select name="kind" defaultValue="complaint">
          {COMPLAINT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`servico.complaintKinds.${kind}`)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("servico.subject")}
        <input name="subject" required minLength={3} />
      </label>
      <label>
        {t("servico.complaintBody")}
        <textarea name="body" required minLength={3} rows={4} />
      </label>
      <label>
        {t("servico.organizationalUnit")}
        <input name="organizationalUnit" required />
      </label>
      <label>
        {t("servico.name")}
        <input name="citizenName" minLength={2} />
      </label>
      <label>
        {t("servico.email")}
        <input name="citizenEmail" type="email" />
      </label>
      <button className="button" type="submit">
        {t("servico.complaintSubmit")}
      </button>
      {created ? (
        <p role="status">
          {t("servico.complaintCreated")} <strong>{created.code}</strong>{" "}
          {t("servico.slaDeadline")} {created.slaDeadlineAt}
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </form>
  );
}

export function PaymentStatusForm() {
  const t = useTranslations();
  const [payment, setPayment] = useState<PaymentReference | null>(null);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    try {
      const result = (await postJson("/api/public/payments/status", {
        reference: String(data.get("reference") ?? "").replace(/\s/g, ""),
      })) as PaymentReference;
      setPayment(result);
    } catch {
      setError(true);
      setPayment(null);
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="inline-form">
        <label>
          {t("servico.paymentReference")}
          <input name="reference" required inputMode="numeric" autoComplete="off" />
        </label>
        <button className="button" type="submit">
          {t("servico.paymentCheck")}
        </button>
      </form>
      {payment ? (
        <p role="status">
          <strong>{payment.description}</strong> · {payment.entity} {payment.reference} ·{" "}
          {t(`servico.paymentStatuses.${payment.status}`)} ·{" "}
          {(payment.amountCents / 100).toFixed(2)} €
        </p>
      ) : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </div>
  );
}

export function CsatForm() {
  const t = useTranslations();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const data = new FormData(event.currentTarget);
    try {
      await postJson("/api/public/csat", {
        subjectType: String(data.get("subjectType") ?? "service_request"),
        subjectCode: String(data.get("subjectCode") ?? ""),
        score: Number(data.get("score") ?? 5),
        comment: String(data.get("comment") ?? "") || undefined,
      });
      setSent(true);
    } catch {
      setError(true);
    }
  }

  return (
    <form onSubmit={onSubmit} className="inline-form">
      <label>
        {t("servico.csatType")}
        <select name="subjectType" defaultValue="service_request">
          <option value="service_request">{t("servico.csatServiceRequest")}</option>
          <option value="incident">{t("servico.csatIncident")}</option>
        </select>
      </label>
      <label>
        {t("servico.csatCode")}
        <input name="subjectCode" required autoComplete="off" />
      </label>
      <label>
        {t("servico.csatScore")}
        <input name="score" type="number" min="1" max="5" defaultValue="5" required />
      </label>
      <label>
        {t("servico.csatComment")}
        <input name="comment" />
      </label>
      <button className="button-secondary" type="submit">
        {t("servico.csatSubmit")}
      </button>
      {sent ? <p role="status">{t("servico.csatThanks")}</p> : null}
      {error ? (
        <p className="degraded-note" role="alert">
          {t("servico.formError")}
        </p>
      ) : null}
    </form>
  );
}
