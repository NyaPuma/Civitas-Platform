const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Outcome carried back in the URL fragment after the IdP login round-trip. */
export type VoterLoginFragment =
  | { kind: "nonce"; nonce: string }
  | { kind: "denied" }
  | { kind: "error" }
  | { kind: "none" };

/**
 * Parses the login-outcome fragment (`#voterNonce=…`, `#voting=denied`,
 * `#voting=error`) the participation callback redirects to. The nonce is
 * returned for component state only; callers must not persist or log it.
 */
export function parseVoterLoginFragment(hash: string): VoterLoginFragment {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const nonce = params.get("voterNonce");
  if (nonce) return { kind: "nonce", nonce };
  const voting = params.get("voting");
  if (voting === "denied") return { kind: "denied" };
  if (voting === "error") return { kind: "error" };
  return { kind: "none" };
}

/** The cycle id when the value is a uuid, otherwise null. */
export function validCycleId(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

/**
 * Builds the participation login redirect. The tenant hostname (port
 * stripped) replaces the configured participation hostname so the service
 * resolves the same tenant from the browser's Host header; the scheme and
 * port stay the participation service's. `returnTo` is the web origin the
 * browser came from, explicit port included — the service accepts any port
 * on the tenant hostname and refuses foreign hosts.
 */
export function buildVoterLoginUrl(input: {
  participationBase: string;
  tenantHost: string;
  tenantProtocol: string;
  cycleId: string;
}): string {
  const host = input.tenantHost.split(",")[0]?.trim() ?? "";
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";
  const protocol = input.tenantProtocol.replace(/:$/, "").toLowerCase();
  const target = new URL(input.participationBase);
  target.hostname = hostname;
  target.pathname = "/public/voter/login";
  target.search = "";
  target.hash = "";
  target.searchParams.set("cycleId", input.cycleId);
  target.searchParams.set(
    "returnTo",
    `${protocol}://${host}/participation/${input.cycleId}`,
  );
  return target.toString();
}
