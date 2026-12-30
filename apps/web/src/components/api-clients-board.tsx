"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { PERMISSIONS, type ApiClient } from "@civitas/contracts";

export function ApiClientsBoard() {
  const t = useTranslations();
  const [clients, setClients] = useState<ApiClient[]>([]);
  const [secretOnce, setSecretOnce] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/api-clients", {
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return;
      setClients(((await response.json()) as { items: ApiClient[] }).items);
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const scopes = String(form.get("scopes") ?? "")
      .split(/\s+/)
      .map((scope) => scope.trim())
      .filter((scope) => (PERMISSIONS as readonly string[]).includes(scope));
    try {
      const response = await fetch("/api/api-clients", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          scopes,
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("create failed");
      const created = (await response.json()) as ApiClient & { clientSecret: string };
      setSecretOnce(created.clientSecret);
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    } finally {
      setPending(false);
    }
  }

  async function rotate(client: ApiClient) {
    setError(null);
    try {
      const response = await fetch(`/api/api-clients/${client.id}/rotate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("rotate failed");
      const rotated = (await response.json()) as { clientSecret: string };
      setSecretOnce(rotated.clientSecret);
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  async function setStatus(client: ApiClient, status: "active" | "disabled") {
    setError(null);
    try {
      const response = await fetch(`/api/api-clients/${client.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("update failed");
      await refresh();
    } catch {
      setError(t("errors.networkTryAgain"));
    }
  }

  return (
    <div className="stack">
      <p>{t("settings.apiClientsBody")}</p>
      {secretOnce ? (
        <p role="status">
          {t("settings.apiClientsSecretOnce")}{" "}
          <bdi dir="ltr"><code>{secretOnce}</code></bdi>
        </p>
      ) : null}
      <form onSubmit={onCreate} className="inline-form">
        <label>
          {t("settings.apiClientsName")}
          <input name="name" required minLength={2} maxLength={120} />
        </label>
        <label>
          {t("settings.apiClientsScopes")}
          <input name="scopes" placeholder="incidents:read content:read" />
        </label>
        <button className="button" type="submit" disabled={pending}>
          {t("settings.apiClientsCreate")}
        </button>
      </form>
      <ul className="record-list">
        {clients.map((client) => (
          <li key={client.id}>
            <strong>{client.name}</strong>
            <p>
              {t("settings.apiClientsClientId")}: <bdi dir="ltr">{client.clientId}</bdi> ·{" "}
              {client.status} · {client.scopes.join(" ")}
            </p>
            <div className="inline-form">
              <button type="button" className="button-secondary" onClick={() => void rotate(client)}>
                {t("settings.apiClientsRotate")}
              </button>
              {client.status === "active" ? (
                <button type="button" className="button-secondary" onClick={() => void setStatus(client, "disabled")}>
                  {t("settings.apiClientsDisable")}
                </button>
              ) : (
                <button type="button" className="button-secondary" onClick={() => void setStatus(client, "active")}>
                  {t("settings.apiClientsEnable")}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
