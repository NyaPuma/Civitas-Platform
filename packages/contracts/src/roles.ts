export const ROLES = ["tenant_admin", "operator", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PARTICIPATION_PERMISSIONS = [
  "participation:read",
  "participation:manage",
  "participation:review",
  "participation:publish",
  "assembly:manage",
] as const;

export const PERMISSIONS = [
  "incidents:read",
  "incidents:write",
  "layers:read",
  "layers:write",
  "layers:import",
  "resources:read",
  "resources:write",
  "content:read",
  "content:write",
  "content:review",
  "documents:read",
  "documents:write",
  "support-points:read",
  "support-points:write",
  "risks:read",
  "risks:write",
  "territorial:read",
  "territorial:write",
  "protection:sensitive",
  "admin:manage",
  ...PARTICIPATION_PERMISSIONS,
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  tenant_admin: [
    "incidents:read",
    "incidents:write",
    "layers:read",
    "layers:write",
    "layers:import",
    "resources:read",
    "resources:write",
    "content:read",
    "content:write",
    "content:review",
    "documents:read",
    "documents:write",
    "support-points:read",
    "support-points:write",
    "risks:read",
    "risks:write",
    "territorial:read",
    "territorial:write",
    "protection:sensitive",
    "admin:manage",
    ...PARTICIPATION_PERMISSIONS,
  ],
  operator: [
    "incidents:read",
    "incidents:write",
    "layers:read",
    "layers:write",
    "layers:import",
    "resources:read",
    "resources:write",
    "content:read",
    "content:write",
    "documents:read",
    "documents:write",
    "support-points:read",
    "support-points:write",
    "risks:read",
    "risks:write",
    "territorial:read",
    "territorial:write",
    "participation:read",
    "participation:review",
  ],
  viewer: ["incidents:read", "layers:read", "resources:read", "content:read", "documents:read", "support-points:read", "risks:read", "territorial:read", "participation:read"],
};

export function permissionsForRole(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(
  granted: readonly string[],
  required: Permission,
): boolean {
  return granted.includes(required);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
