"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  PLAN_ACTIVATION_LEVELS,
  PLAN_KINDS,
  type EmergencyPlan,
} from "@civitas/contracts";

async function postJson(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
}

export function PlansBoard({
  initialPlans,
  canWrite,
}: {
  initialPlans: EmergencyPlan[];
  canWrite: boolean;
}) {
  const t = useTranslations();
  const [plans, setPlans] = useState(initialPlans);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/protection/plans", { cache: "no-store" });
    if (response.ok) setPlans(((await response.json()) as { items: EmergencyPlan[] }).items);
  }, []);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await postJson("/api/protection/plans", {
      code: String(form.get("code") ?? ""),
      title: String(form.get("title") ?? ""),
      kind: String(form.get("kind") ?? "municipal"),
      body: String(form.get("body") ?? ""),
    });
    if (!response.ok) return setError(true);
    event.currentTarget.reset();
    await refresh();
  }

  async function setLevel(plan: EmergencyPlan, level: string) {
    setError(false);
    const response = await fetch(`/api/protection/plans/${plan.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ activationLevel: level, expectedVersion: plan.version }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    await refresh();
  }

  async function addItem(event: FormEvent<HTMLFormElement>, planId: string) {
    event.preventDefault();
    setError(false);
    const form = new FormData(event.currentTarget);
    const response = await postJson(`/api/protection/plans/${planId}/checklist`, {
      roleTitle: String(form.get("roleTitle") ?? ""),
      task: String(form.get("task") ?? ""),
      sortOrder: 0,
    });
    if (!response.ok) return setError(true);
    await refresh();
  }

  async function toggleItem(planId: string, itemId: string, done: boolean) {
    setError(false);
    const response = await fetch(`/api/protection/plans/${planId}/checklist/${itemId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ done: !done }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return setError(true);
    await refresh();
  }

  return (
    <div className="stack">
      {error ? <p role="alert">{t("errors.networkTryAgain")}</p> : null}
      {plans.map((plan) => (
        <section className="card" key={plan.id}>
          <h3>
            {plan.code} — {plan.title}
          </h3>
          <p>
            {t("protection.planLevel")}:{" "}
            <strong>{t(`protection.level_${plan.activationLevel}` as "protection.level_inactive")}</strong>
          </p>
          {plan.body ? <p>{plan.body}</p> : null}
          {canWrite ? (
            <p className="inline-form">
              <label>
                {t("protection.planLevel")}
                <select
                  value={plan.activationLevel}
                  onChange={(e) => void setLevel(plan, e.target.value)}
                >
                  {PLAN_ACTIVATION_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {t(`protection.level_${level}` as "protection.level_inactive")}
                    </option>
                  ))}
                </select>
              </label>
              <a className="button-secondary" href={`/api/protection/plans/${plan.id}/cap`}>
                {t("protection.cap")}
              </a>
            </p>
          ) : null}
          <ul className="record-list">
            {plan.checklist.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.done}
                    disabled={!canWrite}
                    onChange={() => void toggleItem(plan.id, item.id, item.done)}
                  />{" "}
                  <strong>{item.roleTitle}:</strong> {item.task}
                </label>
              </li>
            ))}
          </ul>
          {canWrite ? (
            <form onSubmit={(e) => void addItem(e, plan.id)} className="inline-form">
              <label>{t("protection.checklistRole")}<input name="roleTitle" required /></label>
              <label>{t("protection.checklistTask")}<input name="task" required /></label>
              <button className="button" type="submit">{t("protection.checklistAdd")}</button>
            </form>
          ) : null}
        </section>
      ))}
      {canWrite ? (
        <form onSubmit={onCreate} className="stack card">
          <h3>{t("protection.planCreate")}</h3>
          <label>{t("protection.planCode")}<input name="code" required /></label>
          <label>{t("fields.title")}<input name="title" required minLength={3} /></label>
          <label>
            {t("protection.planKind")}
            <select name="kind" defaultValue="municipal">
              {PLAN_KINDS.map((kind) => (
                <option key={kind} value={kind}>{kind}</option>
              ))}
            </select>
          </label>
          <label>{t("protection.planBody")}<textarea name="body" rows={3} /></label>
          <button className="button" type="submit">{t("protection.planCreate")}</button>
        </form>
      ) : null}
    </div>
  );
}
