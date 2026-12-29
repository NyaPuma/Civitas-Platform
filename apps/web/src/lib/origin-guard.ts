const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function parseHost(value: string | null): { hostname: string; port: string | null } | null {
  if (!value) return null;
  const host = value.split(",")[0]?.trim().toLowerCase();
  if (!host) return null;
  const match = /^(?<hostname>[^:]+)(?::(?<port>\d{1,5}))?$/.exec(host);
  if (!match?.groups) return null;
  return { hostname: match.groups.hostname ?? "", port: match.groups.port ?? null };
}

/**
 * CSRF guard for the cookie-authenticated BFF: mutating requests must be
 * same-origin. Safe methods and header-less non-browser calls pass (handlers
 * still require a session cookie); a present Origin must match the host the
 * request arrived on, and an explicit cross-site fetch signal always fails.
 */
export function isSameOriginMutation(input: {
  method: string;
  origin: string | null;
  host: string | null;
  forwardedHost?: string | null;
  secFetchSite?: string | null;
}): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;
  if (input.secFetchSite?.toLowerCase() === "cross-site") return false;
  if (!input.origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(input.origin);
  } catch {
    return false;
  }
  const expected = parseHost(input.forwardedHost ?? input.host);
  if (!expected) return true;
  const actual = parseHost(parsed.host);
  if (!actual || actual.hostname !== expected.hostname) return false;
  // Ports only bind when both sides carry one: a proxy-facing Host often
  // drops the port the browser Origin keeps (and URL strips default ports).
  return actual.port === null || expected.port === null || actual.port === expected.port;
}
