import type { Permission, Role } from "@civitas/contracts";
import { hasPermission } from "@civitas/contracts";

export interface TenantContext {
  readonly tenantId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly role: Role;
  readonly permissions: readonly string[];
}

export type TenantContextErrorCode =
  | "missing_tenant"
  | "tenant_mismatch"
  | "forbidden"
  | "invalid_token";

export class TenantContextError extends Error {
  constructor(
    readonly code: TenantContextErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "TenantContextError";
  }

  get httpStatus(): 401 | 403 {
    return this.code === "invalid_token" || this.code === "missing_tenant"
      ? 401
      : 403;
  }
}

export function requirePermission(
  context: Pick<TenantContext, "permissions">,
  permission: Permission,
): void {
  if (!hasPermission(context.permissions, permission)) {
    throw new TenantContextError(
      "forbidden",
      `Missing permission: ${permission}`,
    );
  }
}

/**
 * The tenant resolved from the request host must equal the tenant bound to
 * the verified credential. Never accept either value alone.
 */
export function assertTenantMatch(
  hostTenantId: string | null,
  credentialTenantId: string,
): void {
  if (!hostTenantId) {
    throw new TenantContextError("missing_tenant", "Unknown tenant host");
  }
  if (hostTenantId !== credentialTenantId) {
    throw new TenantContextError(
      "tenant_mismatch",
      "Tenant host does not match credential",
    );
  }
}
