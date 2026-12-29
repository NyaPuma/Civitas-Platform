"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ASSESSMENT_DECISIONS,
  ASSESSMENT_ELIGIBILITIES,
  ASSESSMENT_FEASIBILITIES,
  PROPOSAL_CATEGORIES,
  PROPOSAL_TRANSITIONS,
  listStaffProposalsResponseSchema,
  staffProposalDetailSchema,
  type AssessmentDecision,
  type AssessmentEligibility,
  type AssessmentFeasibility,
  type LocaleCode,
  type ProposalCategory,
  type ProposalStatus,
  type StaffProposal,
  type StaffProposalDetail,
} from "@civitas/contracts";
import { CivicRecordList, CivicRecordRow } from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicPagination } from "@/components/civic/civic-pagination";
import { domainLabel } from "@/lib/domain-labels";
import { formatDate, formatDateTime } from "@/lib/format";

export interface ProposalReviewBoardProps {
  initialProposals: StaffProposal[];
  canManage: boolean;
  canPublish: boolean;
}

interface BoardMessage {
  tone: "ok" | "error";
  text: string;
}

/**
 * The technical evaluation board. Every action goes through the BFF to the
 * participation service, which rechecks the permission: `canManage` and
 * `canPublish` only decide which controls are worth rendering.
 */
export function ProposalReviewBoard({
  initialProposals,
  canManage,
  canPublish,
}: ProposalReviewBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [items, setItems] = useState<StaffProposal[]>(initialProposals);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StaffProposalDetail | null>(null);
  const [message, setMessage] = useState<BoardMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [shown, setShown] = useState(10);

  const [feasibility, setFeasibility] =
    useState<AssessmentFeasibility>("feasible");
  const [eligibility, setEligibility] =
    useState<AssessmentEligibility>("eligible");
  const [decision, setDecision] = useState<AssessmentDecision>("approve");
  const [assessmentCost, setAssessmentCost] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [reason, setReason] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] = useState<ProposalCategory>("other");
  const [editCost, setEditCost] = useState("");
  const [editReason, setEditReason] = useState("");

  const refreshList = useCallback(async () => {
    const response = await fetch("/api/participation/proposals", {
      cache: "no-store",
    });
    if (!response.ok) return;
    const parsed = listStaffProposalsResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (parsed.success) setItems(parsed.data.items);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const response = await fetch(`/api/participation/proposals/${id}`, {
      cache: "no-store",
    });
    const parsed = staffProposalDetailSchema.safeParse(
      await response.json().catch(() => null),
    );
    const next = parsed.success ? parsed.data : null;
    setDetail(next);
    if (next) {
      setEditTitle(next.title);
      setEditDescription(next.description);
      setEditCategory(next.category);
      setEditCost(
        next.estimatedCostCents === null
          ? ""
          : String(next.estimatedCostCents / 100),
      );
      setAssessmentCost("");
      setInternalNotes("");
      setDocumentId("");
    }
  }, []);

  async function select(id: string): Promise<void> {
    const switching = id !== selectedId;
    setSelectedId(switching ? id : null);
    setMessage(null);
    if (switching) {
      // Forms start clean for a new proposal; the shared reason survives the
      // refresh after an action on the same one.
      setReason("");
      setEditReason("");
    }
    if (!switching) {
      setDetail(null);
      return;
    }
    await loadDetail(id);
  }

  async function send(
    url: string,
    method: "POST" | "PATCH",
    body?: unknown,
  ): Promise<boolean> {
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(url, {
        method,
        ...(body === undefined
          ? {}
          : {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            }),
      });
      if (response.status === 409) {
        setMessage({ tone: "error", text: t("review.conflict") });
        await refreshList();
        if (selectedId) await loadDetail(selectedId);
        return false;
      }
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setMessage({
          tone: "error",
          text: payload?.error?.message ?? t("review.failed"),
        });
        return false;
      }
      await refreshList();
      if (selectedId) await loadDetail(selectedId);
      return true;
    } catch {
      setMessage({ tone: "error", text: t("errors.networkTryAgain") });
      return false;
    } finally {
      setPending(false);
    }
  }

  const cents = (value: string): number | undefined => {
    const amount = Number(value);
    return value.trim() !== "" && Number.isFinite(amount) && amount > 0
      ? Math.round(amount * 100)
      : undefined;
  };

  async function recordAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const ok = await send(
      `/api/participation/proposals/${detail.id}/assessments`,
      "POST",
      {
        feasibility,
        eligibility,
        decision,
        ...(cents(assessmentCost) === undefined
          ? {}
          : { estimatedCostCents: cents(assessmentCost) }),
        ...(internalNotes.trim() ? { internalNotes: internalNotes.trim() } : {}),
      },
    );
    if (ok) {
      setAssessmentCost("");
      setInternalNotes("");
    }
  }

  async function moveStatus(target: ProposalStatus) {
    if (!detail) return;
    await send(`/api/participation/proposals/${detail.id}/status`, "POST", {
      status: target,
      expectedVersion: detail.version,
      reason,
    });
  }

  async function publish() {
    if (!detail) return;
    await send(`/api/participation/proposals/${detail.id}/publish`, "POST");
  }

  async function linkDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const ok = await send(
      `/api/participation/proposals/${detail.id}/documents`,
      "POST",
      { documentId: documentId.trim() },
    );
    if (ok) setDocumentId("");
  }

  async function saveRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const ok = await send(
      `/api/participation/proposals/${detail.id}`,
      "PATCH",
      {
        title: editTitle.trim(),
        description: editDescription.trim(),
        category: editCategory,
        estimatedCostCents: cents(editCost) ?? null,
        reason: editReason.trim(),
        expectedVersion: detail.version,
      },
    );
    if (ok) setEditReason("");
  }

  const date = (value: string) => formatDate(locale, new Date(value));
  const dateTime = (value: string) => formatDateTime(locale, new Date(value), "UTC");

  return (
    <div className="stack">
      {message ? (
        <p
          className={message.tone === "error" ? "alert" : "muted"}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="muted">{t("review.empty")}</p>
      ) : (
        <>
          <CivicRecordList label={t("review.title")}>
            {items.slice(0, shown).map((proposal) => (
              <CivicRecordRow
                key={proposal.id}
                title={proposal.title}
                stamp={
                  <>
                    {domainLabel(t, "proposalStatus", proposal.status)}
                    {proposal.revised ? ` · ${t("review.revised")}` : ""}
                  </>
                }
                metadata={
                  <>
                    {proposal.reference} ·{" "}
                    {domainLabel(t, "proposalCategory", proposal.category)} ·{" "}
                    {date(proposal.submittedAt)}
                  </>
                }
                actions={
                  <button
                    className="button ghost"
                    type="button"
                    aria-expanded={selectedId === proposal.id}
                    onClick={() => void select(proposal.id)}
                  >
                    {proposal.reference}
                  </button>
                }
              />
            ))}
          </CivicRecordList>
          <CivicPagination
            shown={shown}
            total={items.length}
            step={10}
            moreLabel={t("actions.loadMore")}
            onShowMore={() => setShown((prev) => prev + 10)}
            onShowLess={() => setShown(10)}
          />
        </>
      )}

      {detail ? (
        <section className="card stack" aria-label={detail.reference}>
          <CivicSectionHeader
            level={3}
            title={`${detail.reference} · ${detail.title}`}
            description={
              <>
                {domainLabel(t, "proposalStatus", detail.status)} ·{" "}
                {domainLabel(t, "proposalCategory", detail.category)} ·{" "}
                {t("common.version", { version: detail.version })}
              </>
            }
          />

          <form
            className="form stack"
            aria-label={t("review.assessTitle")}
            onSubmit={recordAssessment}
          >
            <h4>{t("review.assessTitle")}</h4>
            <div className="row-form">
              <label className="field">
                <span>{t("review.feasibility")}</span>
                <select
                  value={feasibility}
                  onChange={(event) =>
                    setFeasibility(event.target.value as AssessmentFeasibility)
                  }
                >
                  {ASSESSMENT_FEASIBILITIES.map((value) => (
                    <option key={value} value={value}>
                      {domainLabel(t, "assessmentFeasibility", value)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("review.eligibility")}</span>
                <select
                  value={eligibility}
                  onChange={(event) =>
                    setEligibility(event.target.value as AssessmentEligibility)
                  }
                >
                  {ASSESSMENT_ELIGIBILITIES.map((value) => (
                    <option key={value} value={value}>
                      {domainLabel(t, "assessmentEligibility", value)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("review.decision")}</span>
                <select
                  value={decision}
                  onChange={(event) =>
                    setDecision(event.target.value as AssessmentDecision)
                  }
                >
                  {ASSESSMENT_DECISIONS.map((value) => (
                    <option key={value} value={value}>
                      {domainLabel(t, "assessmentDecision", value)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>{t("proposals.estimatedCost")}</span>
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={assessmentCost}
                onChange={(event) => setAssessmentCost(event.target.value)}
              />
              <small className="muted">{t("review.costInEuros")}</small>
            </label>
            <label className="field">
              <span>{t("fields.internalNotes")}</span>
              <textarea
                rows={2}
                value={internalNotes}
                onChange={(event) => setInternalNotes(event.target.value)}
              />
            </label>
            <button className="button" type="submit" disabled={pending}>
              {t("review.recordAssessment")}
            </button>
          </form>

          <section className="stack" aria-label={t("fields.status")}>
            <div className="masthead-actions">
              {PROPOSAL_TRANSITIONS[detail.status]
                .filter((target) => target !== "published")
                .map((target) => (
                  <button
                    key={target}
                    className="button ghost"
                    type="button"
                    disabled={pending || reason.trim().length < 3}
                    onClick={() => void moveStatus(target)}
                  >
                    {domainLabel(t, "proposalStatus", target)}
                  </button>
                ))}
              {canPublish && detail.status === "approved" ? (
                <button
                  className="button"
                  type="button"
                  disabled={pending}
                  onClick={() => void publish()}
                >
                  {t("actions.publish")}
                </button>
              ) : null}
            </div>
            <label className="field">
              <span>{t("review.reason")}</span>
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          </section>

          {canManage && detail.status !== "published" ? (
            <>
              <form
                className="form stack"
                aria-label={t("review.reviseTitle")}
                onSubmit={saveRevision}
              >
                <h4>{t("review.reviseTitle")}</h4>
                <label className="field">
                  <span>{t("fields.title")}</span>
                  <input
                    value={editTitle}
                    minLength={5}
                    maxLength={200}
                    onChange={(event) => setEditTitle(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>{t("proposals.descriptionLabel")}</span>
                  <textarea
                    rows={3}
                    value={editDescription}
                    minLength={20}
                    maxLength={10_000}
                    onChange={(event) => setEditDescription(event.target.value)}
                  />
                </label>
                <div className="row-form">
                  <label className="field">
                    <span>{t("fields.category")}</span>
                    <select
                      value={editCategory}
                      onChange={(event) =>
                        setEditCategory(event.target.value as ProposalCategory)
                      }
                    >
                      {PROPOSAL_CATEGORIES.map((value) => (
                        <option key={value} value={value}>
                          {domainLabel(t, "proposalCategory", value)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t("proposals.estimatedCost")}</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={editCost}
                      onChange={(event) => setEditCost(event.target.value)}
                    />
                    <small className="muted">{t("review.costInEuros")}</small>
                  </label>
                </div>
                <label className="field">
                  <span>{t("review.reason")}</span>
                  <input
                    value={editReason}
                    minLength={3}
                    maxLength={2_000}
                    onChange={(event) => setEditReason(event.target.value)}
                  />
                </label>
                <button
                  className="button"
                  type="submit"
                  disabled={pending || editReason.trim().length < 3}
                >
                  {t("review.saveRevision")}
                </button>
              </form>

              <form
                className="form stack"
                aria-label={t("documents.title")}
                onSubmit={linkDocument}
              >
                <h4>{t("documents.title")}</h4>
                <label className="field">
                  <span>{t("review.documentId")}</span>
                  <input
                    value={documentId}
                    placeholder="00000000-0000-0000-0000-000000000000"
                    onChange={(event) => setDocumentId(event.target.value)}
                  />
                </label>
                <button
                  className="button ghost"
                  type="submit"
                  disabled={pending || !documentId.trim()}
                >
                  {t("review.linkDocument")}
                </button>
                {detail.documents.length > 0 ? (
                  <ul>
                    {detail.documents.map((document) => (
                      <li key={document.documentId}>{document.documentId}</li>
                    ))}
                  </ul>
                ) : null}
              </form>
            </>
          ) : null}

          {detail.assessments.length > 0 ? (
            <section className="stack">
              <h4>{t("review.history")}</h4>
              <ul>
                {detail.assessments.map((assessment) => (
                  <li key={assessment.id}>
                    {domainLabel(t, "assessmentDecision", assessment.decision)} ·{" "}
                    {domainLabel(t, "assessmentFeasibility", assessment.feasibility)} ·{" "}
                    {domainLabel(t, "assessmentEligibility", assessment.eligibility)} ·{" "}
                    {dateTime(assessment.createdAt)}
                    {assessment.internalNotes ? (
                      <p className="muted">{assessment.internalNotes}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {detail.revisions.length > 0 ? (
            <section className="stack">
              <h4>{t("review.revisionHistory")}</h4>
              <ul>
                {detail.revisions.map((revision) => (
                  <li key={revision.id}>
                    {revision.reason} · {dateTime(revision.createdAt)}
                    <p className="muted">{revision.title}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
