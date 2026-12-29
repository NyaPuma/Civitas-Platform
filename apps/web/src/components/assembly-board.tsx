"use client";

import { useCallback, useState, type FormEvent } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  ASSEMBLY_MEETING_TYPES,
  VOTE_OUTCOMES,
  assemblyMeetingDetailSchema,
  listAssemblyMeetingsResponseSchema,
  type AssemblyMeeting,
  type AssemblyMeetingDetail,
  type AssemblyMeetingStatus,
  type AssemblyMotionStatus,
  type LocaleCode,
  type VoteOutcome,
} from "@civitas/contracts";
import { CivicRecordList, CivicRecordRow } from "@/components/civic/civic-record-list";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicCollapsibleForm } from "@/components/civic/civic-collapsible-form";
import { CivicPagination } from "@/components/civic/civic-pagination";
import { domainLabel } from "@/lib/domain-labels";
import { formatDate, formatDateTime } from "@/lib/format";

interface BoardMessage {
  tone: "ok" | "error";
  text: string;
}

const MEETING_NEXT: Record<AssemblyMeetingStatus, AssemblyMeetingStatus[]> = {
  draft: ["scheduled"],
  scheduled: ["published"],
  published: ["completed", "archived"],
  completed: ["archived"],
  archived: [],
};

const MOTION_NEXT: Record<AssemblyMotionStatus, AssemblyMotionStatus[]> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["approved", "rejected", "withdrawn"],
  approved: [],
  rejected: [],
  withdrawn: [],
};

/**
 * Sends one staff write through the BFF. The participation service rechecks
 * `assembly:manage` on every call; this component only renders controls a
 * permitted operator can use. Forms are uncontrolled so each motion has its
 * own without per-item state.
 */
function useAssemblySend(
  t: ReturnType<typeof useTranslations>,
  refresh: () => Promise<void>,
) {
  const [message, setMessage] = useState<BoardMessage | null>(null);
  const [pending, setPending] = useState(false);

  const send = useCallback(
    async (url: string, method: "POST" | "PATCH", body?: unknown) => {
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
          setMessage({ tone: "error", text: t("assemblies.conflict") });
          await refresh();
          return false;
        }
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          setMessage({
            tone: "error",
            text: payload?.error?.message ?? t("assemblies.failed"),
          });
          return false;
        }
        await refresh();
        return true;
      } catch {
        setMessage({ tone: "error", text: t("errors.networkTryAgain") });
        return false;
      } finally {
        setPending(false);
      }
    },
    [refresh, t],
  );

  return { message, pending, send };
}

function Message({ message }: { message: BoardMessage | null }) {
  if (!message) return null;
  return (
    <p className={message.tone === "error" ? "alert" : "muted"} role="alert">
      {message.text}
    </p>
  );
}

export interface AssemblyBoardProps {
  initialMeetings: AssemblyMeeting[];
  canManage: boolean;
}

/** Meeting list with the create-meeting form for the management index. */
export function AssemblyBoard({ initialMeetings, canManage }: AssemblyBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [meetings, setMeetings] = useState<AssemblyMeeting[]>(initialMeetings);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [shown, setShown] = useState(10);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/assemblies", { cache: "no-store" });
    if (!response.ok) return;
    const parsed = listAssemblyMeetingsResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (parsed.success) setMeetings(parsed.data.items);
  }, []);

  const { message, pending, send } = useAssemblySend(t, refresh);

  async function createMeeting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const startsAt = String(data.get("startsAt") ?? "");
    const parsedDate = startsAt ? new Date(startsAt) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime())) return;
    const minutesDocumentId = String(data.get("minutesDocumentId") ?? "").trim();
    const ok = await send("/api/assemblies", "POST", {
      title: String(data.get("title") ?? "").trim(),
      description: String(data.get("description") ?? "").trim() || undefined,
      type: String(data.get("type") ?? "ordinary"),
      startsAt: parsedDate.toISOString(),
      location: String(data.get("location") ?? "").trim() || undefined,
      ...(minutesDocumentId ? { minutesDocumentId } : {}),
    });
    if (ok) form.reset();
  }

  return (
    <div className="stack">
      <Message message={message} />
      {canManage ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("assemblies.createMeeting")}`}
          closeLabel={t("actions.cancel")}
        >
          <form
            className="form stack"
            aria-label={t("assemblies.createMeetingTitle")}
            onSubmit={createMeeting}
          >
            <label className="field">
              <span>{t("fields.title")}</span>
              <input name="title" required minLength={3} maxLength={200} />
            </label>
            <div className="row-form">
              <label className="field">
                <span>{t("fields.type")}</span>
                <select name="type" defaultValue="ordinary">
                  {ASSEMBLY_MEETING_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {domainLabel(t, "meetingType", type)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("fields.startsAt")}</span>
                <input name="startsAt" type="datetime-local" required />
              </label>
              <label className="field">
                <span>{t("fields.location")}</span>
                <input name="location" maxLength={500} />
              </label>
            </div>
            <label className="field">
              <span>{t("assemblies.description")}</span>
              <textarea name="description" rows={2} maxLength={20_000} />
            </label>
            <label className="field">
              <span>{t("assemblies.minutesDocumentId")}</span>
              <input name="minutesDocumentId" />
            </label>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {t("assemblies.createMeeting")}
              </button>
            </div>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      <div className="civic-filter-bar" role="group" aria-label={t("fields.status")}>
        <button
          type="button"
          className="civic-filter-chip"
          aria-pressed={statusFilter === "all"}
          onClick={() => {
            setStatusFilter("all");
            setShown(10);
          }}
        >
          {meetings.length}
        </button>
        {(["draft", "scheduled", "published", "completed", "archived"] as const).map(
          (status) => (
            <button
              key={status}
              type="button"
              className="civic-filter-chip"
              aria-pressed={statusFilter === status}
              onClick={() => {
                setStatusFilter(status);
                setShown(10);
              }}
            >
              {domainLabel(t, "meetingStatus", status)} (
              {meetings.filter((m) => m.status === status).length})
            </button>
          ),
        )}
      </div>

      {(() => {
        const visible =
          statusFilter === "all"
            ? meetings
            : meetings.filter((m) => m.status === statusFilter);
        if (visible.length === 0) {
          return <p className="muted">{t("assemblies.empty")}</p>;
        }
        return (
          <>
            <CivicRecordList label={t("assemblies.manageTitle")}>
              {visible.slice(0, shown).map((meeting) => (
                <CivicRecordRow
                  key={meeting.id}
                  title={
                    <Link href={`/assemblies/${meeting.id}/manage`}>
                      {meeting.title}
                    </Link>
                  }
                  stamp={domainLabel(t, "meetingStatus", meeting.status)}
                  metadata={
                    <>
                      {domainLabel(t, "meetingType", meeting.type)} ·{" "}
                      {formatDate(locale, new Date(meeting.startsAt))}
                      {meeting.location ? ` · ${meeting.location}` : ""}
                    </>
                  }
                />
              ))}
            </CivicRecordList>
            <CivicPagination
              shown={shown}
              total={visible.length}
              step={10}
              moreLabel={t("actions.loadMore")}
              onShowMore={() => setShown((prev) => prev + 10)}
              onShowLess={() => setShown(10)}
            />
          </>
        );
      })()}
    </div>
  );
}

export interface AssemblyDetailBoardProps {
  initialDetail: AssemblyMeetingDetail;
  canManage: boolean;
}

/** One meeting: transitions, agenda, motions and voting records. */
export function AssemblyDetailBoard({
  initialDetail,
  canManage,
}: AssemblyDetailBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [detail, setDetail] = useState<AssemblyMeetingDetail>(initialDetail);

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/assemblies/${initialDetail.id}`, {
      cache: "no-store",
    });
    if (!response.ok) return;
    const parsed = assemblyMeetingDetailSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (parsed.success) setDetail(parsed.data);
  }, [initialDetail.id]);

  const { message, pending, send } = useAssemblySend(t, refresh);
  const date = (value: string) =>
    formatDateTime(locale, new Date(value), "UTC");

  async function transitionMeeting(target: AssemblyMeetingStatus) {
    await send(`/api/assemblies/${detail.id}/transition`, "POST", {
      status: target,
      expectedVersion: detail.version,
    });
  }

  async function addAgendaItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await send(`/api/assemblies/${detail.id}/agenda-items`, "POST", {
      position: Number(data.get("position")),
      title: String(data.get("title") ?? "").trim(),
      description: String(data.get("description") ?? "").trim() || undefined,
    });
    if (ok) form.reset();
  }

  async function addMotion(
    event: FormEvent<HTMLFormElement>,
    itemId: string,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await send(
      `/api/assemblies/${detail.id}/agenda-items/${itemId}/motions`,
      "POST",
      { text: String(data.get("text") ?? "").trim() },
    );
    if (ok) form.reset();
  }

  async function transitionMotion(
    itemId: string,
    motionId: string,
    target: AssemblyMotionStatus,
    version: number,
  ) {
    await send(
      `/api/assemblies/${detail.id}/agenda-items/${itemId}/motions/${motionId}/status`,
      "POST",
      { status: target, expectedVersion: version },
    );
  }

  async function recordVote(
    event: FormEvent<HTMLFormElement>,
    itemId: string,
    motionId: string,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await send(
      `/api/assemblies/${detail.id}/agenda-items/${itemId}/motions/${motionId}/voting-records`,
      "POST",
      {
        outcome: String(data.get("outcome") ?? "approved") as VoteOutcome,
        votesFor: Number(data.get("votesFor")),
        votesAgainst: Number(data.get("votesAgainst")),
        abstentions: Number(data.get("abstentions")),
      },
    );
    if (ok) form.reset();
  }

  async function publishRecord(
    itemId: string,
    motionId: string,
    recordId: string,
  ) {
    await send(
      `/api/assemblies/${detail.id}/agenda-items/${itemId}/motions/${motionId}/voting-records/${recordId}/publish`,
      "POST",
    );
  }

  return (
    <section className="card stack" aria-label={detail.title}>
      <CivicSectionHeader
        title={detail.title}
        description={
          <>
            {domainLabel(t, "meetingType", detail.type)} ·{" "}
            {domainLabel(t, "meetingStatus", detail.status)} ·{" "}
            {date(detail.startsAt)}
            {detail.location ? ` · ${detail.location}` : ""}
          </>
        }
      />
      <Message message={message} />
      {detail.description ? <p>{detail.description}</p> : null}

      {canManage && MEETING_NEXT[detail.status].length > 0 ? (
        <div className="masthead-actions">
          {MEETING_NEXT[detail.status].map((target) => (
            <button
              key={target}
              className="button ghost"
              type="button"
              disabled={pending}
              onClick={() => void transitionMeeting(target)}
            >
              {domainLabel(t, "meetingStatus", target)}
            </button>
          ))}
        </div>
      ) : null}

      <section aria-label={t("assemblies.agendaTitle")}>
        <CivicSectionHeader
          level={3}
          title={t("assemblies.agendaTitle")}
        />
        {detail.agendaItems.length === 0 ? (
          <p className="muted">{t("assemblies.emptyAgenda")}</p>
        ) : null}
        {detail.agendaItems.map((item) => (
          <section key={item.id} className="stack" aria-label={item.title}>
            <h4>
              {item.position}. {item.title}{" "}
              <span className="badge">
                {domainLabel(t, "agendaItemStatus", item.status)}
              </span>
            </h4>
            {item.description ? <p>{item.description}</p> : null}

            {item.motions.map((motion) => (
              <section
                key={motion.id}
                className="stack"
                aria-label={motion.text}
              >
                <p>
                  {motion.text}{" "}
                  <span className="badge">
                    {domainLabel(t, "motionStatus", motion.status)}
                  </span>
                </p>
                {motion.decisionText ? (
                  <p className="muted">{motion.decisionText}</p>
                ) : null}
                {canManage && MOTION_NEXT[motion.status].length > 0 ? (
                  <div className="masthead-actions">
                    {MOTION_NEXT[motion.status].map((target) => (
                      <button
                        key={target}
                        className="button ghost"
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          void transitionMotion(
                            item.id,
                            motion.id,
                            target,
                            motion.version,
                          )
                        }
                      >
                        {domainLabel(t, "motionStatus", target)}
                      </button>
                    ))}
                  </div>
                ) : null}

                {motion.votingRecords.map((record) => (
                  <p key={record.id}>
                    {domainLabel(t, "voteOutcome", record.outcome)} ·{" "}
                    {t("assemblies.votesSummary", {
                      votesFor: record.votesFor,
                      votesAgainst: record.votesAgainst,
                      abstentions: record.abstentions,
                    })}{" "}
                    {record.publishedAt ? (
                      <span className="muted">{date(record.publishedAt)}</span>
                    ) : (
                      <>
                        <span className="badge">
                          {t("assemblies.notPublished")}
                        </span>{" "}
                        {canManage ? (
                          <button
                            className="button ghost"
                            type="button"
                            disabled={pending}
                            onClick={() =>
                              void publishRecord(item.id, motion.id, record.id)
                            }
                          >
                            {t("actions.publish")}
                          </button>
                        ) : null}
                      </>
                    )}
                  </p>
                ))}

                {canManage &&
                (motion.status === "approved" ||
                  motion.status === "rejected") &&
                motion.votingRecords.length === 0 ? (
                  <form
                    className="form stack"
                    aria-label={t("assemblies.recordVoteTitle")}
                    onSubmit={(event) =>
                      void recordVote(event, item.id, motion.id)
                    }
                  >
                    <h5>{t("assemblies.recordVoteTitle")}</h5>
                    <div className="row-form">
                      <label className="field">
                        <span>{t("assemblies.outcome")}</span>
                        <select name="outcome" defaultValue="approved">
                          {VOTE_OUTCOMES.map((outcome) => (
                            <option key={outcome} value={outcome}>
                              {domainLabel(t, "voteOutcome", outcome)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>{t("assemblies.votesFor")}</span>
                        <input
                          name="votesFor"
                          type="number"
                          min={0}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>{t("assemblies.votesAgainst")}</span>
                        <input
                          name="votesAgainst"
                          type="number"
                          min={0}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>{t("assemblies.abstentions")}</span>
                        <input
                          name="abstentions"
                          type="number"
                          min={0}
                          required
                        />
                      </label>
                    </div>
                    <button
                      className="button"
                      type="submit"
                      disabled={pending}
                    >
                      {t("assemblies.recordVote")}
                    </button>
                  </form>
                ) : null}
              </section>
            ))}

            {canManage ? (
              <form
                className="form stack"
                aria-label={t("assemblies.addMotionTitle")}
                onSubmit={(event) => void addMotion(event, item.id)}
              >
                <label className="field">
                  <span>{t("assemblies.motionText")}</span>
                  <textarea
                    name="text"
                    rows={2}
                    required
                    minLength={3}
                    maxLength={10_000}
                  />
                </label>
                <button className="button ghost" type="submit" disabled={pending}>
                  {t("assemblies.addMotionTitle")}
                </button>
              </form>
            ) : null}
          </section>
        ))}

        {canManage ? (
          <form
            className="form stack"
            aria-label={t("assemblies.addAgendaItemTitle")}
            onSubmit={addAgendaItem}
          >
            <h4>{t("assemblies.addAgendaItemTitle")}</h4>
            <div className="row-form">
              <label className="field">
                <span>{t("assemblies.position")}</span>
                <input name="position" type="number" min={1} required />
              </label>
              <label className="field">
                <span>{t("assemblies.agendaItemTitle")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
            </div>
            <label className="field">
              <span>{t("assemblies.description")}</span>
              <textarea name="description" rows={2} maxLength={20_000} />
            </label>
            <button className="button ghost" type="submit" disabled={pending}>
              {t("assemblies.addAgendaItemTitle")}
            </button>
          </form>
        ) : null}
      </section>
    </section>
  );
}
