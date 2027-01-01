"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

export function AlertSubscriptionForm({
  initialUnsubscribeToken,
  defaultParish,
}: {
  initialUnsubscribeToken?: string;
  defaultParish?: string;
}) {
  const t = useTranslations();
  const [status, setStatus] = useState<"idle" | "done" | "unsubscribed" | "error">(
    "idle",
  );
  const [unsubscribeToken, setUnsubscribeToken] = useState<string | null>(
    initialUnsubscribeToken ?? null,
  );
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const form = new FormData(event.currentTarget);
    const topics = String(form.get("topics") ?? "")
      .split(",")
      .map((topic) => topic.trim())
      .filter(Boolean)
      .slice(0, 20);
    try {
      const response = await fetch("/api/public/alert-subscriptions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          parish: String(form.get("parish") ?? "") || undefined,
          topics,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("subscribe failed");
      const body = (await response.json()) as { unsubscribeToken?: string };
      setUnsubscribeToken(body.unsubscribeToken ?? null);
      setStatus("done");
    } catch {
      setStatus("error");
    } finally {
      setPending(false);
    }
  }

  async function onUnsubscribe() {
    if (!unsubscribeToken) return;
    setPending(true);
    try {
      const response = await fetch("/api/public/alert-subscriptions/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: unsubscribeToken }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("unsubscribe failed");
      setStatus("unsubscribed");
      setUnsubscribeToken(null);
    } catch {
      setStatus("error");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="form">
      <div className="row-form">
        <label className="field grow">
          <span>{t("subscriptions.email")}</span>
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label className="field grow">
          <span>{t("subscriptions.parish")}</span>
          <input name="parish" type="text" defaultValue={defaultParish ?? ""} />
        </label>
        <label className="field grow">
          <span>{t("subscriptions.topics")}</span>
          <input name="topics" type="text" />
        </label>
      </div>
      <div className="masthead-actions">
        <button type="submit" className="button" disabled={pending}>
          {t("subscriptions.submit")}
        </button>
        {unsubscribeToken ? (
          <button
            type="button"
            className="button ghost"
            onClick={onUnsubscribe}
            disabled={pending}
          >
            {t("subscriptions.unsubscribe")}
          </button>
        ) : null}
      </div>
      {status === "done" ? <p className="muted" role="status">{t("subscriptions.subscribed")}</p> : null}
      {status === "unsubscribed" ? <p className="muted" role="status">{t("subscriptions.unsubscribed")}</p> : null}
      {status === "error" ? <p className="alert" role="alert">{t("errors.networkTryAgain")}</p> : null}
    </form>
  );
}
