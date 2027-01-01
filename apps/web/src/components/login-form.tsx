"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

interface MfaChallenge {
  challengeToken: string;
  enrollmentRequired: boolean;
  enrollmentSecret?: string;
  otpauthUrl?: string;
}

export function LoginForm() {
  const router = useRouter();
  const t = useTranslations();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);

  function completeLogin() {
    router.replace("/workspace");
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          password: data.get("password"),
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { mfaRequired?: boolean; challengeToken?: string; enrollmentRequired?: boolean; enrollmentSecret?: string; otpauthUrl?: string; error?: { message?: string } }
        | null;
      if (!response.ok) {
        setError(body?.error?.message ?? t("login.failed"));
        setPending(false);
        return;
      }
      if (body?.mfaRequired && body.challengeToken) {
        setChallenge({
          challengeToken: body.challengeToken,
          enrollmentRequired: Boolean(body.enrollmentRequired),
          enrollmentSecret: body.enrollmentSecret,
          otpauthUrl: body.otpauthUrl,
        });
        setPending(false);
        return;
      }
      completeLogin();
    } catch {
      setError(t("errors.networkTryAgain"));
      setPending(false);
    }
  }

  async function onVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge) return;
    setPending(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          challengeToken: challenge.challengeToken,
          code: String(data.get("code") ?? ""),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("login.failed"));
        setPending(false);
        return;
      }
      completeLogin();
    } catch {
      setError(t("errors.networkTryAgain"));
      setPending(false);
    }
  }

  if (challenge) {
    return (
      <form className="form" method="post" onSubmit={onVerify}>
        <h2>{t("login.mfaTitle")}</h2>
        {challenge.enrollmentRequired && challenge.enrollmentSecret ? (
          <>
            <p>{t("login.mfaEnrollBody")}</p>
            <p>
              {t("login.mfaSecret")}:{" "}
              <bdi dir="ltr">
                <code>{challenge.enrollmentSecret}</code>
              </bdi>
            </p>
            {challenge.otpauthUrl ? (
              <p>
                <bdi dir="ltr">
                  <code>{challenge.otpauthUrl}</code>
                </bdi>
              </p>
            ) : null}
          </>
        ) : null}
        <label className="field">
          <span>{t("login.mfaCode")}</span>
          <input
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="\d{6}"
            maxLength={6}
          />
        </label>
        {error ? (
          <p className="alert" role="alert">
            {error}
          </p>
        ) : null}
        <button className="button" type="submit" disabled={pending}>
          {pending ? t("login.signingIn") : t("login.mfaVerify")}
        </button>
      </form>
    );
  }

  return (
    <form className="form" method="post" onSubmit={onSubmit}>
      <label className="field">
        <span>{t("fields.email")}</span>
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={320}
        />
      </label>
      <label className="field">
        <span>{t("fields.password")}</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={200}
        />
      </label>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
      <button className="button" type="submit" disabled={pending}>
        {pending ? t("login.signingIn") : t("common.signIn")}
      </button>
    </form>
  );
}
