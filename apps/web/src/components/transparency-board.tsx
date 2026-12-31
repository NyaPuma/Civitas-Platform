"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  CONTRACT_STATUSES,
  PROGRAMME_PROJECT_STATUSES,
  type ConsultationComment,
  type KpiIndicator,
  type ProgrammeProject,
  type TransparencyContract,
} from "@civitas/contracts";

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

interface InformationRequestItem {
  id: string;
  code: string;
  requesterName: string;
  subject: string;
  body: string;
  status: string;
  legalDeadlineAt: string;
}

interface WhistleblowingItem {
  id: string;
  code: string;
  category: string;
  body: string;
  status: string;
}

interface AccessibilityItem {
  id: string;
  pageUrl: string;
  description: string;
  status: string;
}

export function TransparencyBoard({
  canSensitive,
}: {
  canSensitive: boolean;
}) {
  const t = useTranslations();
  const [contracts, setContracts] = useState<TransparencyContract[]>([]);
  const [indicators, setIndicators] = useState<KpiIndicator[]>([]);
  const [projects, setProjects] = useState<ProgrammeProject[]>([]);
  const [pendingComments, setPendingComments] = useState<ConsultationComment[]>([]);
  const [informationRequests, setInformationRequests] = useState<InformationRequestItem[]>([]);
  const [whistleblowing, setWhistleblowing] = useState<WhistleblowingItem[]>([]);
  const [accessibility, setAccessibility] = useState<AccessibilityItem[]>([]);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const [c, i, p, comments, lada, feedback] = await Promise.all([
        fetchJson("/api/participation/transparency/contracts"),
        fetchJson("/api/participation/transparency/indicators"),
        fetchJson("/api/participation/transparency/projects"),
        fetchJson("/api/participation/transparency/comments?status=pending"),
        fetchJson("/api/participation/transparency/information-requests"),
        fetchJson("/api/participation/transparency/accessibility-feedback"),
      ]);
      setContracts((c as { items: TransparencyContract[] }).items);
      setIndicators((i as { items: KpiIndicator[] }).items);
      setProjects((p as { items: ProgrammeProject[] }).items);
      setPendingComments((comments as { items: ConsultationComment[] }).items);
      setInformationRequests((lada as { items: InformationRequestItem[] }).items);
      setAccessibility((feedback as { items: AccessibilityItem[] }).items);
      if (canSensitive) {
        const w = await fetchJson("/api/participation/transparency/whistleblowing");
        setWhistleblowing((w as { items: WhistleblowingItem[] }).items);
      }
    } catch {
      setError(true);
    }
  }, [canSensitive]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>, url: string, build: (f: FormData) => unknown) {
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

  const num = (f: FormData, key: string) => Number(String(f.get(key) ?? 0));
  const str = (f: FormData, key: string) => String(f.get(key) ?? "");
  const opt = (f: FormData, key: string) => {
    const value = str(f, key).trim();
    return value ? value : undefined;
  };

  return (
    <div>
      {error ? (
        <p className="degraded-note" role="alert">
          {t("transparency.formError")}
        </p>
      ) : null}

      <section className="card" aria-labelledby="manage-contracts">
        <h2 id="manage-contracts">{t("transparency.contractsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/participation/transparency/contracts", (f) => ({
              title: str(f, "title"),
              contractorName: str(f, "contractorName"),
              procedureType: str(f, "procedureType"),
              amountCents: Math.round(num(f, "amountCents") * 100),
              status: str(f, "status"),
              notice: opt(f, "notice"),
              baseUrl: opt(f, "baseUrl"),
            }))
          }
        >
          <label>{t("transparency.contractTitle")}<input name="title" required minLength={3} /></label>
          <label>{t("transparency.contractContractor")}<input name="contractorName" required minLength={2} /></label>
          <label>{t("transparency.contractProcedure")}<input name="procedureType" required /></label>
          <label>{t("transparency.contractAmount")}<input name="amountCents" type="number" step="0.01" min="0" required /></label>
          <label>{t("transparency.contractStatus")}
            <select name="status" defaultValue="planned">
              {CONTRACT_STATUSES.map((s) => (
                <option key={s} value={s}>{t(`transparency.contractStatuses.${s}`)}</option>
              ))}
            </select>
          </label>
          <label>{t("transparency.contractNotice")}<input name="notice" /></label>
          <label>{t("transparency.contractBaseUrl")}<input name="baseUrl" type="url" /></label>
          <button className="button" type="submit">{t("transparency.manageCreate")}</button>
        </form>
        <ul className="record-list">
          {contracts.map((c) => (
            <li key={c.id}>
              <strong>{c.title}</strong> · {c.contractorName} · {c.amountCents / 100} €
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="manage-kpis">
        <h2 id="manage-kpis">{t("transparency.kpisTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/participation/transparency/indicators", (f) => ({
              code: str(f, "code"),
              name: str(f, "name"),
              unit: str(f, "unit"),
              sdgGoal: opt(f, "sdgGoal") ? num(f, "sdgGoal") : undefined,
              targetValue: opt(f, "targetValue") ? num(f, "targetValue") : undefined,
            }))
          }
        >
          <label>{t("transparency.kpiCode")}<input name="code" required /></label>
          <label>{t("transparency.kpiName")}<input name="name" required minLength={2} /></label>
          <label>{t("transparency.kpiUnit")}<input name="unit" required /></label>
          <label>{t("transparency.kpiTarget")}<input name="targetValue" type="number" step="any" /></label>
          <label>{t("transparency.kpiSdg")}<input name="sdgGoal" type="number" min="1" max="17" /></label>
          <button className="button" type="submit">{t("transparency.manageCreate")}</button>
        </form>
        <ul className="record-list">
          {indicators.map((indicator) => (
            <li key={indicator.id}>
              <strong>{indicator.code}</strong> · {indicator.name}
              <form
                className="inline-form"
                onSubmit={(e) =>
                  void submit(
                    e,
                    `/api/participation/transparency/indicators/${indicator.id}/values`,
                    (f) => ({ periodLabel: str(f, "periodLabel"), value: num(f, "value") }),
                  )
                }
              >
                <label>{t("transparency.kpiPeriod")}<input name="periodLabel" required placeholder="2026-Q2" /></label>
                <label>{t("transparency.kpiValue")}<input name="value" type="number" step="any" required /></label>
                <button className="button-secondary" type="submit">{t("transparency.kpiRecordValue")}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="manage-projects">
        <h2 id="manage-projects">{t("transparency.projectsTitle")}</h2>
        <form
          className="inline-form"
          onSubmit={(e) =>
            void submit(e, "/api/participation/transparency/projects", (f) => ({
              title: str(f, "title"),
              description: str(f, "description"),
              status: str(f, "status"),
              budgetCents: Math.round(num(f, "budgetCents") * 100),
              executedCents: Math.round(num(f, "executedCents") * 100),
              parish: opt(f, "parish"),
            }))
          }
        >
          <label>{t("transparency.projectTitle")}<input name="title" required minLength={3} /></label>
          <label>{t("transparency.projectDescription")}<input name="description" /></label>
          <label>{t("transparency.contractStatus")}
            <select name="status" defaultValue="planned">
              {PROGRAMME_PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>{t(`transparency.projectStatuses.${s}`)}</option>
              ))}
            </select>
          </label>
          <label>{t("transparency.projectBudget")}<input name="budgetCents" type="number" step="0.01" min="0" required /></label>
          <label>{t("transparency.projectExecuted")}<input name="executedCents" type="number" step="0.01" min="0" defaultValue="0" /></label>
          <label>{t("transparency.projectParish")}<input name="parish" /></label>
          <button className="button" type="submit">{t("transparency.manageCreate")}</button>
        </form>
        <ul className="record-list">
          {projects.map((p) => (
            <li key={p.id}>
              <strong>{p.title}</strong> · {p.status}
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="manage-comments">
        <h2 id="manage-comments">{t("transparency.commentsTitle")}</h2>
        {pendingComments.length === 0 ? <p>{t("transparency.commentsEmpty")}</p> : null}
        <ul className="record-list">
          {pendingComments.map((comment) => (
            <li key={comment.id}>
              <strong>{comment.authorName}</strong> ({comment.targetType}/{comment.targetId}): {comment.body}
              <span>
                {" "}
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/participation/transparency/comments/${comment.id}/moderate`, {
                      decision: "published",
                    }).then(load).catch(() => setError(true))
                  }
                >
                  {t("transparency.commentPublish")}
                </button>{" "}
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/participation/transparency/comments/${comment.id}/moderate`, {
                      decision: "rejected",
                    }).then(load).catch(() => setError(true))
                  }
                >
                  {t("transparency.commentReject")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="manage-lada">
        <h2 id="manage-lada">{t("transparency.ladaTitle")}</h2>
        <ul className="record-list">
          {informationRequests.map((item) => (
            <li key={item.id}>
              <strong>{item.code}</strong> · {item.subject} · {item.status}
              <p>{item.body}</p>
              <form
                className="inline-form"
                onSubmit={(e) =>
                  void submit(
                    e,
                    `/api/participation/transparency/information-requests/${item.id}/respond`,
                    (f) => ({ status: str(f, "status"), answer: opt(f, "answer") }),
                  )
                }
              >
                <label>{t("transparency.ladaAnswerStatus")}
                  <select name="status" defaultValue="answered">
                    <option value="answered">{t("transparency.ladaStatuses.answered")}</option>
                    <option value="extended">{t("transparency.ladaStatuses.extended")}</option>
                    <option value="refused">{t("transparency.ladaStatuses.refused")}</option>
                  </select>
                </label>
                <label>{t("transparency.ladaAnswer")}<input name="answer" /></label>
                <button className="button-secondary" type="submit">{t("transparency.ladaRespond")}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      {canSensitive ? (
        <section className="card" aria-labelledby="manage-whistleblowing">
          <h2 id="manage-whistleblowing">{t("transparency.whistleblowingTitle")}</h2>
          <ul className="record-list">
            {whistleblowing.map((item) => (
              <li key={item.id}>
                <strong>{item.code}</strong> · {item.category} · {item.status}
                <p>{item.body}</p>
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/participation/transparency/whistleblowing/${item.id}/transition`, {
                      status: "under_review",
                    }).then(load).catch(() => setError(true))
                  }
                >
                  {t("transparency.whistleblowingUnderReview")}
                </button>{" "}
                <button
                  className="button-secondary"
                  type="button"
                  onClick={() =>
                    void postJson(`/api/participation/transparency/whistleblowing/${item.id}/transition`, {
                      status: "concluded",
                    }).then(load).catch(() => setError(true))
                  }
                >
                  {t("transparency.whistleblowingConcluded")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card" aria-labelledby="manage-accessibility">
        <h2 id="manage-accessibility">{t("accessibility.feedbackTitle")}</h2>
        <ul className="record-list">
          {accessibility.map((item) => (
            <li key={item.id}>
              <strong>{item.pageUrl}</strong> · {item.status} — {item.description}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
