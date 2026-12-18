"use client";

import { useCallback, useState, type FormEvent } from "react";
import type { ListMembersResponse, Member } from "@civitas/contracts";

const ROLES: Member["role"][] = ["tenant_admin", "operator", "viewer"];

export interface TeamBoardProps {
  initialMembers: Member[];
  currentUserId: string;
}

export function TeamBoard({ initialMembers, currentUserId }: TeamBoardProps) {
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
        setError(body?.error?.message ?? "Could not invite the member");
        return;
      }
      form.reset();
      await refresh();
    } catch {
      setError("Network error. Try again.");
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
      setError(body?.error?.message ?? "Could not change the role");
    }
    await refresh();
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`Remove ${member.email} from this municipality?`)) return;
    setError(null);
    const response = await fetch(`/api/members/${member.userId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(body?.error?.message ?? "Could not remove the member");
    }
    await refresh();
  }

  return (
    <div className="stack">
      <form className="form row-form" onSubmit={inviteMember}>
        <label className="field grow">
          <span>Email</span>
          <input name="email" type="email" required maxLength={320} />
        </label>
        <label className="field">
          <span>Display name</span>
          <input name="displayName" maxLength={120} />
        </label>
        <label className="field">
          <span>Role</span>
          <select name="role" defaultValue="viewer">
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Password (new accounts)</span>
          <input name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" />
        </label>
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Inviting…" : "Invite member"}
        </button>
      </form>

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
                <span className="badge">you</span>
              ) : null}
              {member.status !== "active" ? (
                <span className="badge status-out_of_service">{member.status}</span>
              ) : null}
            </div>
            <div className="resource-main">
              <label className="field inline-field">
                <span className="sr-only">Role for {member.email}</span>
                <select
                  value={member.role}
                  disabled={member.userId === currentUserId}
                  onChange={(event) =>
                    void changeRole(member, event.target.value as Member["role"])
                  }
                >
                  {ROLES.map((role) => (
                    <option key={role} value={role}>
                      {role.replace("_", " ")}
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
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
