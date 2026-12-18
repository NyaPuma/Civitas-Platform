/**
 * Normalizes an HTTP host value: strips an optional scheme, path, port and
 * trailing dot, lowercases it. Returns null for anything that cannot be a
 * plain DNS hostname (IP literals, userinfo, invalid characters).
 */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim().toLowerCase();
  if (!value) return null;

  if (value.includes("://")) {
    try {
      value = new URL(value).host;
    } catch {
      return null;
    }
  }

  if (value.startsWith("[")) return null; // IPv6 literal - not a tenant domain
  value = value.replace(/:\d{1,5}$/, "");
  value = value.replace(/\.$/, "");

  if (value.length === 0 || value.length > 253) return null;
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value)) return null;
  if (value.split(".").some((label) => label.length === 0 || label.length > 63)) {
    return null;
  }
  return value;
}

/**
 * Host used for tenant resolution. A trusted reverse proxy may supply
 * X-Forwarded-Host; otherwise the Host header is used. This is only a lookup
 * key - authorization still requires a matching verified credential.
 */
export function requestHost(input: {
  host: string | undefined;
  forwardedHost: string | undefined;
  trustProxy: boolean;
}): string | null {
  const candidate =
    input.trustProxy && input.forwardedHost
      ? (input.forwardedHost.split(",")[0] ?? "").trim()
      : input.host;
  return normalizeHost(candidate);
}
