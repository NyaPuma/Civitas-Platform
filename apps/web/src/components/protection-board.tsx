"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  OPERATION_LOG_KINDS,
  VOLUNTEER_STATUSES,
  type LocaleCode,
  type OperationLogEntry,
  type Shift,
  type Volunteer,
} from "@civitas/contracts";
import { formatDateTime } from "@/lib/format";

async function postJson(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
}

export function ProtectionBoard({
  initialLog,
  initialShifts,
  initialVolunteers,
  canWrite,
}: {
  initialLog: OperationLogEntry[];
  initialShifts: Shift[];
  initialVolunteers: Volunteer[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [log, setLog] = useState(initialLog);
  const [shifts, setShifts] = useState(initialShifts);
  const [volunteers, setVolunteers] = useState(initialVolunteers);
  const [error, setError] = useState(false);
  const [queued, setQueued] = useState(0);

  // Offline field mode: diary entries made without network are queued in
  // localStorage and replayed on the next online pass.
  const replayQueue = useCallback(async () => {
    let items: { kind: string; body: string }[] = [];
    try {
      items = JSON.parse(localStorage.getItem("civitas-log-queue") ?? "[]") as {
        kind: string;
        body: string;
      }[];
    } catch {
      items = [];
    }
    setQueued(items.length);
    if (items.length === 0) return;
    const remaining: typeof items = [];
    for (const item of items) {
      try {
        const response = await postJson("/api/protection/log", item);
        if (!response.ok) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    try {
      localStorage.setItem("civitas-log-queue", JSON.stringify(remaining));
    } catch {
      // storage unavailable: queue stays in memory count only
    }
    setQueued(remaining.length);
    if (remaining.length < items.length) {
      try {
        const response = await fetch("/api/protection/log?limit=100", {
          cache: "no-store",
        });
        if (response.ok) {
          setLog(((await response.json()) as { items: OperationLogEntry[] }).items);
        }
      } catch {
        // still offline; queue remains stored
      }
    }
  }, []);

  useEffect(() => {
    void replayQueue();
    const onOnline = () => void replayQueue();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [replayQueue]);

  const refreshLog = useCallback(async () => {
    const response = await fetch("/api/protection/log?limit=100", { cache: "no-store" });
    if (response.ok) setLog(((await response.json()) as { items: OperationLogEntry[] }).items);
  }, []);
  const refreshShifts = useCallback(async () => {
    const response = await fetch("/api/protection/shifts?limit=100", { cache: "no-store" });
    if (response.ok) setShifts(((await response.json()) as { items: Shift[] }).items);
  }, []);
  const refreshVolunteers = useCallback(async () => {
    const response = await fetch("/api/protection/volunteers?limit=100", { cache: "no-store" });
    if (response.ok) setVolunteers(((await response.json()) as { items: Volunteer[] }).items);
  }, []);

  async function onLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const entry = {
      kind: String(form.get("kind") ?? "note"),
      body: String(form.get("body") ?? ""),
    };
    try {
      const response = await postJson("/api/protection/log", entry);
      if (!response.ok) throw new Error("log failed");
      event.currentTarget.reset();
      await refreshLog();
    } catch {
      try {
        const existing = JSON.parse(
          localStorage.getItem("civitas-log-queue") ?? "[]",
        ) as unknown[];
        existing.push(entry);
        localStorage.setItem("civitas-log-queue", JSON.stringify(existing));
        setQueued(existing.length);
        event.currentTarget.reset();
      } catch {
        setError(true);
      }
    }
  }

  async function onShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await postJson("/api/protection/shifts", {
      displayName: String(form.get("displayName") ?? ""),
      roleTitle: String(form.get("roleTitle") ?? ""),
      startsAt: new Date(String(form.get("startsAt") ?? "")).toISOString(),
      endsAt: new Date(String(form.get("endsAt") ?? "")).toISOString(),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refreshShifts();
  }

  async function onVolunteer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await postJson("/api/protection/volunteers", {
      displayName: String(form.get("displayName") ?? ""),
      contact: String(form.get("contact") ?? ""),
      certifications: String(form.get("certifications") ?? "")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refreshVolunteers();
  }

  async function setVolunteerStatus(volunteer: Volunteer, status: string) {
    setError(false);
    const response = await fetch(`/api/protection/volunteers/${volunteer.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, expectedVersion: volunteer.version }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    await refreshVolunteers();
  }

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}

      <section className="card">
        <h2>{t("protection.logTitle")}</h2>
        <p>{t("protection.logBody")}</p>
        {queued > 0 ? (
          <p role="status">
            {t("pwa.queuedEntries")} {queued}
          </p>
        ) : null}
        <ul className="record-list">
          {log.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.kind}</strong>{" "}
              <span className="muted">{formatDateTime(locale, new Date(entry.createdAt))}</span>
              <p>{entry.body}</p>
              {entry.mentions.length ? <p>@{entry.mentions.join(", @")}</p> : null}
            </li>
          ))}
        </ul>
        {canWrite ? (
          <form onSubmit={onLog} className="inline-form">
            <label>
              {t("protection.logKind")}
              <select name="kind" defaultValue="note">
                {OPERATION_LOG_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{kind}</option>
                ))}
              </select>
            </label>
            <label>
              {t("protection.logEntry")}
              <input name="body" required maxLength={5000} />
            </label>
            <button className="button" type="submit">{t("protection.logCreate")}</button>
            <a className="button-secondary" href="/api/protection/log/export">
              {t("protection.logExport")}
            </a>
          </form>
        ) : null}
      </section>

      <section className="card">
        <h2>{t("protection.shiftTitle")}</h2>
        <ul className="record-list">
          {shifts.map((shift) => (
            <li key={shift.id}>
              <strong>{shift.displayName}</strong> — {shift.roleTitle}{" "}
              <span className="muted">
                {formatDateTime(locale, new Date(shift.startsAt))} →{" "}
                {formatDateTime(locale, new Date(shift.endsAt))}
              </span>
            </li>
          ))}
        </ul>
        {canWrite ? (
          <form onSubmit={onShift} className="inline-form">
            <label>{t("protection.shiftName")}<input name="displayName" required /></label>
            <label>{t("protection.shiftRole")}<input name="roleTitle" required /></label>
            <label>{t("protection.shiftStart")}<input name="startsAt" type="datetime-local" required /></label>
            <label>{t("protection.shiftEnd")}<input name="endsAt" type="datetime-local" required /></label>
            <button className="button" type="submit">{t("protection.shiftCreate")}</button>
          </form>
        ) : null}
      </section>

      <section className="card">
        <h2>{t("protection.volunteerTitle")}</h2>
        <ul className="record-list">
          {volunteers.map((volunteer) => (
            <li key={volunteer.id}>
              <strong>{volunteer.displayName}</strong> — {volunteer.status}
              <p>{volunteer.certifications.join(", ")}</p>
              {canWrite ? (
                <span className="inline-form">
                  {VOLUNTEER_STATUSES.filter((s) => s !== volunteer.status).map((status) => (
                    <button
                      key={status}
                      type="button"
                      className="button-secondary"
                      onClick={() => void setVolunteerStatus(volunteer, status)}
                    >
                      {status === "mobilized" ? t("protection.volunteerMobilize") : status === "stand_down" ? t("protection.volunteerStandDown") : status}
                    </button>
                  ))}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {canWrite ? (
          <form onSubmit={onVolunteer} className="inline-form">
            <label>{t("protection.volunteerName")}<input name="displayName" required /></label>
            <label>{t("protection.volunteerContact")}<input name="contact" required /></label>
            <label>{t("protection.volunteerCerts")}<input name="certifications" /></label>
            <button className="button" type="submit">{t("protection.volunteerCreate")}</button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
