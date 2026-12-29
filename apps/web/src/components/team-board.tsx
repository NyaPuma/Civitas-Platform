"use client";

import { useCallback, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { ListMembersResponse, Member } from "@civitas/contracts";
import { domainLabel } from "@/lib/domain-labels";
import { CivicCollapsibleForm } from "./civic/civic-collapsible-form";

const ROLES: Member["role"][] = ["tenant_admin", "operator", "viewer"];

export interface TeamBoardProps {
  initialMembers: Member[];
  currentUserId: string;
}

export function TeamBoard({ initialMembers, currentUserId }: TeamBoardProps) {
  const t = useTranslations();
  const [members, setMembers] = useState<Member[]>(initialMembers);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/members", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as ListMembersResponse;
    setMembers(body.items);
  }, []);

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password") ?? "");
    try {
      const response = await fetch("/api/members", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          displayName: data.get("displayName") || undefined,
          role: data.get("role"),
          ...(password ? { password } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? t("team.inviteFailed"));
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

  async function changeRole(member: Member, role: Member["role"]) {
    setError(null);
    const response = await fetch(`/api/members/${member.userId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? t("team.roleChangeFailed"));
    }
    await refresh();
  }

  async function removeMember(member: Member) {
    if (!window.confirm(t("team.confirmRemove", { email: member.email })))
      return;
    setError(null);
    const response = await fetch(`/api/members/${member.userId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? t("team.removeFailed"));
    }
    await refresh();
  }

  return (
    <div className="stack">
      <CivicCollapsibleForm
        openLabel={`+ ${t("team.invite")}`}
        closeLabel={t("actions.cancel")}
      >
        <form className="form row-form" onSubmit={inviteMember}>
          <label className="field grow">
            <span>{t("fields.email")}</span>
            <input name="email" type="email" required maxLength={320} />
          </label>
          <label className="field">
            <span>{t("fields.displayName")}</span>
            <input name="displayName" maxLength={120} />
          </label>
          <label className="field">
            <span>{t("fields.role")}</span>
            <select name="role" defaultValue="viewer">
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {domainLabel(t, "role", role)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("team.passwordNewAccounts")}</span>
            <input name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" />
          </label>
          <button className="button" type="submit" disabled={pending}>
            {pending ? t("team.inviting") : t("team.invite")}
          </button>
        </form>
      </CivicCollapsibleForm>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      <ul className="resource-list">
        {members.map((member) => (
          <li key={member.userId} className="resource-item">
            <div className="resource-main">
              <strong>{member.displayName}</strong>
              <span className="muted">{member.email}</span>
              {member.userId === currentUserId ? (
                <span className="badge">{t("team.you")}</span>
              ) : null}
              {member.status !== "active" ? (
                <span className="badge status-out_of_service">
                  {domainLabel(t, "memberStatus", member.status)}
                </span>
              ) : null}
            </div>
            <div className="resource-main">
              <label className="field inline-field">
                <span className="sr-only">
                  {t("team.roleFor", { email: member.email })}
                </span>
                <select
                  value={member.role}
                  disabled={member.userId === currentUserId}
                  onChange={(event) =>
                    void changeRole(member, event.target.value as Member["role"])
                  }
                >
                  {ROLES.map((role) => (
                    <option key={role} value={role}>
                      {domainLabel(t, "role", role)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button ghost"
                type="button"
                disabled={member.userId === currentUserId}
                onClick={() => void removeMember(member)}
              >
                {t("actions.remove")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
