import { CoreForbiddenError, CoreNotFoundError, CoreValidationError } from "../errors.js";
import type { PluginHost } from "../plugins/host.js";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  TENANT_ROLES,
  hasPermission,
  type PermissionRequirement,
  type TenantRole,
} from "../rbac/rbac.js";
import type {
  CmsRepository,
  CustomRoleRecord,
  TenantMemberRecord,
} from "../repositories/cms-repository.js";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type RbacActor =
  | { type: "user"; id: string; customRoleSlug?: string }
  | { type: "api_key"; id: string; scopes: readonly string[] }
  | { type: "system"; id: string };

export class RbacService {
  constructor(
    private readonly repo: CmsRepository,
    private readonly pluginHost: PluginHost,
  ) {}

  async assignMemberRole(
    tenantId: string,
    userId: string,
    role: TenantRole,
  ): Promise<TenantMemberRecord> {
    const trimmedUserId = userId?.trim() ?? "";
    if (!trimmedUserId) {
      throw new CoreValidationError("userId is required");
    }
    if (!TENANT_ROLES.includes(role)) {
      throw new CoreValidationError(`Invalid role "${String(role)}"`);
    }
    if (!(await this.repo.userExists(trimmedUserId))) {
      throw new CoreNotFoundError(`User "${trimmedUserId}" not found`);
    }
    return this.repo.upsertTenantMember(tenantId, trimmedUserId, role);
  }

  async listMembers(tenantId: string): Promise<TenantMemberRecord[]> {
    return this.repo.listTenantMembers(tenantId);
  }

  async removeMember(tenantId: string, userId: string): Promise<void> {
    const deleted = await this.repo.deleteTenantMember(tenantId, userId);
    if (!deleted) {
      throw new CoreNotFoundError(`Member "${userId}" not found in tenant`);
    }
  }

  async createCustomRole(
    tenantId: string,
    input: { slug: string; name: string; permissions: string[] },
  ): Promise<CustomRoleRecord> {
    const slug = input.slug?.trim() ?? "";
    if (!SLUG_REGEX.test(slug)) {
      throw new CoreValidationError(
        "Custom role slug must contain lowercase letters, numbers, and hyphens",
      );
    }
    const name = input.name?.trim() ?? "";
    if (!name) {
      throw new CoreValidationError("Custom role name is required");
    }
    if (!Array.isArray(input.permissions) || input.permissions.length === 0) {
      throw new CoreValidationError("At least one permission is required");
    }
    const permissions = Array.from(
      new Set(input.permissions.map((p) => p.trim()).filter(Boolean)),
    );
    return this.repo.createCustomRole(tenantId, { slug, name, permissions });
  }

  async listRoles(tenantId: string) {
    const customRoles = await this.repo.listCustomRoles(tenantId);
    return {
      builtInRoles: BUILT_IN_ROLE_PERMISSIONS,
      customRoles,
      pluginPermissions: this.pluginHost.getPermissions(),
    };
  }

  async deleteCustomRole(tenantId: string, slug: string): Promise<void> {
    const deleted = await this.repo.deleteCustomRole(tenantId, slug);
    if (!deleted) {
      throw new CoreNotFoundError(`Custom role "${slug}" not found`);
    }
  }

  async resolveActorPermissions(
    tenantId: string,
    actor: RbacActor,
  ): Promise<readonly string[]> {
    if (actor.type === "system") {
      return ["*"];
    }
    if (actor.type === "api_key") {
      return actor.scopes;
    }

    const member = await this.repo.getTenantMember(tenantId, actor.id);
    if (!member) {
      return [];
    }

    const perms = new Set<string>(BUILT_IN_ROLE_PERMISSIONS[member.role]);
    if (actor.customRoleSlug) {
      const custom = await this.repo.getCustomRoleBySlug(tenantId, actor.customRoleSlug);
      if (custom) {
        for (const p of custom.permissions) perms.add(p);
      }
    }
    return Array.from(perms);
  }

  async assertPermission(
    tenantId: string,
    actor: RbacActor,
    requirement: PermissionRequirement,
  ): Promise<void> {
    const perms = await this.resolveActorPermissions(tenantId, actor);
    if (!hasPermission(perms, requirement)) {
      const target = requirement.contentTypeSlug
        ? `${requirement.action}:${requirement.contentTypeSlug}`
        : requirement.action;
      throw new CoreForbiddenError(`Actor lacks required permission "${target}"`);
    }
  }
}
