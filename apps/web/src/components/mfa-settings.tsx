"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

export function MfaSettings({ initialEnabled }: { initialEnabled: boolean }) {
  const t = useTranslations();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [secret, setSecret] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function post(action: string, body?: unknown) {
    const response = await fetch(`/api/auth/mfa/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(5_000),
    });
    return response;
  }

  async function onSetup() {
    setPending(true);
    setError(null);
    try {
      const response = await post("setup");
      if (!response.ok) throw new Error("setup failed");
      setSecret((await response.json()) as { secret: string; otpauthUrl: string });
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function onEnable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const code = String(new FormData(event.currentTarget).get("code") ?? "");
    try {
      const response = await post("enable", { code });
      if (!response.ok) throw new Error("enable failed");
      setEnabled(true);
      setSecret(null);
    } catch {
      setError(t("login.failed"));
    } finally {
      setPending(false);
    }
  }

  async function onDisable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await post("disable", {
        password: String(form.get("password") ?? ""),
        code: String(form.get("code") ?? ""),
      });
      if (!response.ok) throw new Error("disable failed");
      setEnabled(false);
    } catch {
      setError(t("login.failed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <p>
        {t("settings.mfaBody")}{" "}
        <strong>
          {enabled ? t("settings.mfaEnabledState") : t("settings.mfaDisabledState")}
        </strong>
      </p>
      {secret ? (
        <div>
          <p>
            {t("settings.mfaSecretLabel")}: <bdi dir="ltr"><code>{secret.secret}</code></bdi>
          </p>
          <p>
            <bdi dir="ltr"><code>{secret.otpauthUrl}</code></bdi>
          </p>
          <form onSubmit={onEnable} className="inline-form">
            <label>
              {t("login.mfaCode")}
              <input name="code" type="text" inputMode="numeric" required pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
            </label>
            <button className="button" type="submit" disabled={pending}>
              {t("settings.mfaEnable")}
            </button>
          </form>
        </div>
      ) : enabled ? (
        <form onSubmit={onDisable} className="inline-form">
          <label>
            {t("fields.password")}
            <input name="password" type="password" required autoComplete="current-password" />
          </label>
          <label>
            {t("login.mfaCode")}
            <input name="code" type="text" inputMode="numeric" required pattern="\d{6}" maxLength={6} autoComplete="one-time-code" />
          </label>
          <button className="button-secondary" type="submit" disabled={pending}>
            {t("settings.mfaDisable")}
          </button>
        </form>
      ) : (
        <button className="button" type="button" onClick={() => void onSetup()} disabled={pending}>
          {t("settings.mfaSetup")}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
