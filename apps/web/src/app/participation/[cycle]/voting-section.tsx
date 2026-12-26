"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { PublicProposal, VotingState } from "@civitas/contracts";
import { CivicEmptyState } from "@/components/civic/civic-empty-state";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { parseVoterLoginFragment } from "@/lib/voter-login";

interface VotingSectionProps {
  cycleId: string;
  voting: VotingState | null;
  proposals: PublicProposal[];
}

interface ApiErrorBody {
  error?: { code?: string };
}

/**
 * The only assertion source until a citizen identity flow exists: a stable
 * per-browser fixture subject. The fixture provider is refused in production,
 * so this path never runs where a ballot would count.
 */
function fixtureAssertion(): string {
  const key = "civitas:fixture-voter";
  let subject = window.localStorage.getItem(key);
  if (!subject) {
    subject = crypto.randomUUID();
    window.localStorage.setItem(key, subject);
  }
  return `fixture:${subject}`;
}

/**
 * Approval ballot with the cycle's per-cycle limit. Voting is server-driven:
 * the page passes the state it fetched, and the browser never reads
 * environment configuration. When no verified-voter provider is configured
 * the section explains why no ballot can be cast. In OIDC mode the journey
 * is sign-in first: the form stays disabled until the login callback's
 * fragment nonce arrives, and selections are not preserved across the IdP
 * redirect.
 */
export function VotingSection({
  cycleId,
  voting,
  proposals,
}: VotingSectionProps) {
  const t = useTranslations();
  const [selected, setSelected] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [voterNonce, setVoterNonce] = useState<string | null>(null);
  const [loginOutcome, setLoginOutcome] = useState<"denied" | "error" | null>(
    null,
  );
  const limit = voting?.ballotLimit ?? 0;
  const isOidc = voting?.identityMode === "oidc";
  // OIDC is sign-in first: no nonce, no ballot. Fixture mode keeps deciding
  // at submit time, exactly as before.
  const canVote = !isOidc || voterNonce !== null;

  // The login callback returns by fragment: keep the nonce in component
  // state only (never persisted or logged) and clear it from the URL.
  useEffect(() => {
    const parsed = parseVoterLoginFragment(window.location.hash);
    if (parsed.kind === "none") return;
    if (parsed.kind === "nonce") {
      setVoterNonce(parsed.nonce);
    } else {
      setLoginOutcome(parsed.kind);
    }
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
  }, []);

  if (!voting?.votingEnabled) {
    return (
      <section className="card" aria-label={t("participation.voting.title")}>
        <CivicSectionHeader title={t("participation.voting.title")} />
        <p>
          {!voting || voting.status === "voting"
            ? t("participation.voting.disabled")
            : t("participation.voting.notOpen")}
        </p>
      </section>
    );
  }

  function toggle(id: string): void {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      return current.length < limit ? [...current, id] : current;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (selected.length === 0) {
      setError(t("participation.voting.chooseAtLeastOne"));
      return;
    }
    setPending(true);
    setError(null);
    try {
      let nonce: string;
      if (isOidc) {
        if (!voterNonce) return;
        nonce = voterNonce;
      } else {
        const assertionResponse = await fetch(
          "/api/public/participation/voter/assertion",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ assertion: fixtureAssertion(), cycleId }),
          },
        );
        if (assertionResponse.status === 429) {
          setError(t("participation.voting.rateLimited"));
          return;
        }
        if (!assertionResponse.ok) {
          setError(t("participation.voting.failed"));
          return;
        }
        ({ nonce } = (await assertionResponse.json()) as { nonce: string });
      }
      const ballotResponse = await fetch(
        `/api/public/participation/cycles/${encodeURIComponent(cycleId)}/ballots`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ nonce, choices: selected }),
        },
      );
      if (ballotResponse.status === 429) {
        setError(t("participation.voting.rateLimited"));
        return;
      }
      if (!ballotResponse.ok) {
        const body = (await ballotResponse
          .json()
          .catch(() => null)) as ApiErrorBody | null;
        if (ballotResponse.status === 409) {
          if (body?.error?.code === "ballot_duplicate") {
            setError(t("participation.voting.duplicate"));
          } else if (isOidc) {
            // Expired nonce: forget it so the sign-in prompt returns.
            setVoterNonce(null);
            setError(t("participation.voting.signInAgain"));
          } else {
            setError(t("participation.voting.sessionExpired"));
          }
        } else {
          setError(t("participation.voting.failed"));
        }
        return;
      }
      const { receiptHash } = (await ballotResponse.json()) as {
        receiptHash: string;
      };
      setReceipt(receiptHash);
      setSelected([]);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card" aria-label={t("participation.voting.title")}>
      <CivicSectionHeader
        title={t("participation.voting.title")}
        description={t("participation.voting.approvalHint", { limit })}
      />
      {isOidc && !receipt && !voterNonce ? (
        <p>
          <a
            className="button"
            href={`/api/voter/login?cycleId=${encodeURIComponent(cycleId)}`}
          >
            {t("participation.voting.signInToVote")}
          </a>
        </p>
      ) : null}
      {loginOutcome === "denied" ? (
        <p role="alert">{t("participation.voting.notEligible")}</p>
      ) : null}
      {loginOutcome === "error" ? (
        <p role="alert">{t("participation.voting.signInFailed")}</p>
      ) : null}
      {proposals.length === 0 ? (
        <CivicEmptyState title={t("proposals.empty")} />
      ) : receipt ? (
        <p role="status">
          {t("participation.voting.receipt", { receipt })}
        </p>
      ) : (
        <form onSubmit={submit}>
          <fieldset disabled={!canVote}>
            <legend className="sr-only">
              {t("participation.voting.title")}
            </legend>
            {proposals.map((proposal) => {
              const checked = selected.includes(proposal.id);
              return (
                <label key={proposal.id} className="ballot-choice">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selected.length >= limit}
                    onChange={() => toggle(proposal.id)}
                  />
                  {proposal.title}
                </label>
              );
            })}
          </fieldset>
          {selected.length >= limit ? (
            <p role="status">
              {t("participation.voting.limitReached", { limit })}
            </p>
          ) : null}
          <button type="submit" disabled={pending || !canVote}>
            {pending
              ? t("participation.voting.submitting")
              : t("participation.voting.submit")}
          </button>
        </form>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
