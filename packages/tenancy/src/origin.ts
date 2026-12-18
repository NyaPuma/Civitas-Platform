/**
 * Matches a browser Origin against an allowlist entry. A `*` matches exactly
 * one hostname label (e.g. `http://*.localhost:3000` matches
 * `http://acme.localhost:3000` but not `http://a.b.localhost:3000`).
 */
export function matchOrigin(origin: string, pattern: string): boolean {
  if (!pattern.includes("*")) return origin === pattern;
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, "[^./:]+");
  return new RegExp(`^${escaped}$`).test(origin);
}

export function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return false;
  return allowedOrigins.some((pattern) => matchOrigin(origin, pattern));
}
