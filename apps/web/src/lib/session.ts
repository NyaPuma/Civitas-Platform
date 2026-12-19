import { cache } from "react";
import { cookies } from "next/headers";
import type { SessionUser } from "@civitas/contracts";
import { identityUrl } from "./env.ts";

export const ACCESS_COOKIE = "civitas_access";
export const REFRESH_COOKIE = "civitas_refresh";

export async function getAccessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value ?? null;
}

/**
 * Live session check against the identity service (membership revalidated).
 * Memoized per request via React `cache()`: the i18n request config and
 * pages share one `/auth/me` fetch per render, with no cross-request reuse.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = await getAccessToken();
  if (!token) return null;
  try {
    const response = await fetch(`${identityUrl()}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    return (await response.json()) as SessionUser;
  } catch {
    return null;
  }
});

export function canWrite(session: SessionUser | null): boolean {
  return session?.permissions.includes("incidents:write") ?? false;
}
