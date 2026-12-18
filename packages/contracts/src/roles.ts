export const ROLES = ["tenant_admin", "operator", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "incidents:read",
  "incidents:write",
  "layers:read",
  "layers:write",
  "layers:import",
  "admin:manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  tenant_admin: [
    "incidents:read",
    "incidents:write",
    "layers:read",
    "layers:write",
    "layers:import",
    "admin:manage",
  ],
  operator: [
    "incidents:read",
    "incidents:write",
    "layers:read",
    "layers:write",
    "layers:import",
  ],
  viewer: ["incidents:read", "layers:read"],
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
