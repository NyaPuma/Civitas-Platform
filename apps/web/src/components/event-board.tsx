"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  EVENT_CATEGORIES,
  type EventItem,
  type ListEventsResponse,
  type ListPublicEventsResponse,
  type LocaleCode,
  type Pagination,
  type PublicEvent,
} from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";
import { formatDateTime } from "@/lib/format";

export interface EventBoardProps {
  initialEvents: EventItem[];
  initialPagination?: Pagination;
  initialPublicEvents: PublicEvent[];
  canWrite: boolean;
  signedIn: boolean;
}

export function EventBoard({
  initialEvents,
  initialPagination,
  initialPublicEvents,
  canWrite,
  signedIn,
}: EventBoardProps) {
  const t = useTranslations();
  const locale = useLocale() as LocaleCode;
  const [events, setEvents] = useState<EventItem[]>(initialEvents);
  const [pagination, setPagination] = useState<Pagination | null>(
    initialPagination ?? null,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [publicEvents, setPublicEvents] =
    useState<PublicEvent[]>(initialPublicEvents);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const [staff, agenda] = await Promise.all([
      signedIn
        ? fetch("/api/events", {
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
          })
        : Promise.resolve(null),
      fetch("/api/public/events", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      }),
    ]);
    if (staff?.ok) {
      const body = (await staff.json()) as ListEventsResponse;
      setEvents(body.items);
      if (body.pagination) setPagination(body.pagination);
    }
    if (agenda?.ok) {
      const body = (await agenda.json()) as ListPublicEventsResponse;
      setPublicEvents(body.items);
    }
  }, [signedIn]);

  const loadMore = useCallback(async () => {
    if (!pagination?.hasMore || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    const nextOffset = pagination.offset + pagination.limit;
    try {
      const response = await fetch(
        `/api/events?limit=${pagination.limit}&offset=${nextOffset}`,
        { cache: "no-store", signal: AbortSignal.timeout(5_000) },
      );
      if (!response.ok) {
        setError(t("errors.networkTryAgain"));
        return;
      }
      const body = (await response.json()) as ListEventsResponse;
      setEvents((prev) => [...prev, ...body.items]);
      if (body.pagination) setPagination(body.pagination);
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setLoadingMore(false);
    }
  }, [pagination, loadingMore, t]);

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const lon = String(data.get("longitude") ?? "").trim();
    const lat = String(data.get("latitude") ?? "").trim();
    const placeLabel = String(data.get("placeLabel") ?? "").trim();
    try {
      const response = await fetch("/api/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: data.get("title"),
          body: data.get("body"),
          category: data.get("category"),
          startsAt: new Date(String(data.get("startsAt"))).toISOString(),
          endsAt: new Date(String(data.get("endsAt"))).toISOString(),
          ...(placeLabel ? { placeLabel } : {}),
          ...(lon && lat
            ? { geometry: { lon: Number(lon), lat: Number(lat) } }
            : {}),
        }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(payload?.error?.message ?? t("events.createFailed"));
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function transition(item: EventItem, status: "published" | "archived") {
    setError(null);
    const response = await fetch(`/api/events/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, expectedVersion: item.version }),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(payload?.error?.message ?? t("events.updateFailed"));
    }
    await refresh();
  }

  const windowLine = (startsAt: string, endsAt: string) =>
    t("events.window", {
      startsAt: formatDateTime(locale, new Date(startsAt), "UTC"),
      endsAt: formatDateTime(locale, new Date(endsAt), "UTC"),
    });

  return (
    <div className="stack">
      {signedIn && canWrite ? (
        <CivicCollapsibleForm
          openLabel={`+ ${t("events.createDraft")}`}
          closeLabel={t("actions.cancel")}
        >
          <form className="form" onSubmit={createEvent}>
            <div className="row-form">
              <label className="field grow">
                <span>{t("fields.title")}</span>
                <input name="title" required minLength={3} maxLength={200} />
              </label>
              <label className="field">
                <span>{t("fields.category")}</span>
                <select name="category" defaultValue="culture">
                  {EVENT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {domainLabel(t, "eventCategory", category)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>{t("fields.body")}</span>
              <textarea name="body" required minLength={3} maxLength={20000} rows={3} />
            </label>
            <div className="row-form">
              <label className="field">
                <span>{t("fields.startsAt")}</span>
                <input name="startsAt" type="datetime-local" required />
              </label>
              <label className="field">
                <span>{t("fields.endsAt")}</span>
                <input name="endsAt" type="datetime-local" required />
              </label>
              <label className="field grow">
                <span>{t("fields.placeLabel")}</span>
                <input name="placeLabel" maxLength={200} />
              </label>
            </div>
            <div className="row-form">
              <label className="field">
                <span>{t("fields.longitude")}</span>
                <input name="longitude" inputMode="decimal" />
              </label>
              <label className="field">
                <span>{t("fields.latitude")}</span>
                <input name="latitude" inputMode="decimal" />
              </label>
            </div>
            <div>
              <button className="button" type="submit" disabled={pending}>
                {pending ? t("actions.saving") : t("events.createDraft")}
              </button>
            </div>
          </form>
        </CivicCollapsibleForm>
      ) : null}

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      {signedIn ? (
        events.length === 0 ? (
          <p className="muted">{t("events.emptyBoard")}</p>
        ) : (
          <ul className="notice-list">
            {events.map((item) => (
              <li key={item.id} className="notice">
                <div className="incident-main">
                  <strong>{item.title}</strong>
                  <span className="badge">
                    {domainLabel(t, "eventCategory", item.category)}
                  </span>
                  <span className="badge">
                    {domainLabel(t, "eventStatus", item.status)}
                  </span>
                </div>
                <p>{item.body}</p>
                <p className="muted">
                  {windowLine(item.startsAt, item.endsAt)}
                  {item.placeLabel ? ` · ${item.placeLabel}` : ""}
                </p>
                <div className="incident-meta">
                  <span className="muted">
                    {t("events.meta", {
                      date: formatDateTime(
                        locale,
                        new Date(item.createdAt),
                        "UTC",
                      ),
                      version: item.version,
                    })}
                  </span>
                  {canWrite ? (
                    <span className="masthead-actions">
                      {item.status !== "published" ? (
                        <button
                          className="button"
                          type="button"
                          onClick={() => void transition(item, "published")}
                        >
                          {t("actions.publish")}
                        </button>
                      ) : null}
                      {item.status !== "archived" ? (
                        <button
                          className="button ghost"
                          type="button"
                          onClick={() => void transition(item, "archived")}
                        >
                          {t("actions.archive")}
                        </button>
                      ) : null}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {signedIn && pagination?.hasMore ? (
        <div className="masthead-actions">
          <button
            className="button ghost"
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? t("actions.loading") : t("actions.loadMore")}
          </button>
        </div>
      ) : null}

      <section id="events-agenda" aria-labelledby="events-agenda-heading">
        <h2 id="events-agenda-heading">{t("events.agendaTitle")}</h2>
        {publicEvents.length === 0 ? (
          <p className="muted">{t("events.noPublicEvents")}</p>
        ) : (
          <div className="stack">
            {publicEvents.map((item) => (
              <article key={item.id} className="notice">
                <div className="incident-main">
                  <strong>{item.title}</strong>
                  <span className="badge">
                    {domainLabel(t, "eventCategory", item.category)}
                  </span>
                </div>
                <p>{item.body}</p>
                <p className="muted">
                  {windowLine(item.startsAt, item.endsAt)}
                  {item.placeLabel ? ` · ${item.placeLabel}` : ""}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
