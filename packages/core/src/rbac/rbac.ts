export const TENANT_ROLES = ["owner", "admin", "editor", "author", "viewer"] as const;

export type TenantRole = (typeof TENANT_ROLES)[number];

export const BUILT_IN_ROLE_PERMISSIONS: Record<TenantRole, readonly string[]> = {
  owner: ["*"],
  admin: [
    "content:*",
    "media:*",
    "plugins:manage",
    "api_keys:manage",
    "roles:manage",
    "members:manage",
    "audit:read",
  ],
  editor: [
    "content:read",
    "content:write",
    "content:publish",
    "content:delete",
    "media:read",
    "media:write",
    "media:delete",
  ],
  author: ["content:read", "content:write", "media:read", "media:write"],
  viewer: ["content:read", "media:read"],
};

export interface PermissionRequirement {
  action: string;
  contentTypeSlug?: string;
  locale?: string;
}

export function hasPermission(
  granted: readonly string[],
  req: PermissionRequirement,
): boolean {
  if (granted.includes("*")) return true;

  const namespace = req.action.split(":")[0];
  if (namespace && granted.includes(`${namespace}:*`)) return true;

  if (granted.includes(req.action)) return true;

  if (req.contentTypeSlug) {
    if (granted.includes(`${req.action}:${req.contentTypeSlug}`)) return true;
    if (req.locale && granted.includes(`${req.action}:${req.contentTypeSlug}:${req.locale}`)) {
      return true;
    }
  }

  return false;
}
