import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { AuditService, CmsService, RbacService, TenantRole } from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE, RBAC_SERVICE } from "../cms/cms.module.js";

interface AssignMemberBody {
  role: TenantRole;
}

interface CreateCustomRoleBody {
  slug: string;
  name: string;
  permissions: string[];
}

@Controller("tenants/:tenantSlug/rbac")
@UseGuards(TenantAuthGuard)
export class RbacController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(RBAC_SERVICE) private readonly rbac: RbacService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get("members")
  @RequirePermission("members:manage")
  async listMembers(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const members = await this.rbac.listMembers(tenant.id);
    return { members };
  }

  @Put("members/:userId")
  @RequirePermission("members:manage")
  async assignMember(
    @Param("tenantSlug") tenantSlug: string,
    @Param("userId") userId: string,
    @Body() body: AssignMemberBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const member = await this.rbac.assignMemberRole(tenant.id, userId, body.role);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "member.role_updated",
      resourceType: "tenant_member",
      resourceId: userId,
      metadata: { role: body.role },
    });
    return { member };
  }

  @Delete("members/:userId")
  @RequirePermission("members:manage")
  async removeMember(
    @Param("tenantSlug") tenantSlug: string,
    @Param("userId") userId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.rbac.removeMember(tenant.id, userId);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "member.removed",
      resourceType: "tenant_member",
      resourceId: userId,
    });
    return { deleted: true };
  }

  @Get("roles")
  @RequirePermission("roles:manage")
  async listRoles(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return this.rbac.listRoles(tenant.id);
  }

  @Post("roles")
  @HttpCode(201)
  @RequirePermission("roles:manage")
  async createRole(
    @Param("tenantSlug") tenantSlug: string,
    @Body() body: CreateCustomRoleBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const role = await this.rbac.createCustomRole(tenant.id, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "role.created",
      resourceType: "custom_role",
      resourceId: role.slug,
      metadata: { permissions: role.permissions },
    });
    return { role };
  }

  @Delete("roles/:roleSlug")
  @RequirePermission("roles:manage")
  async deleteRole(
    @Param("tenantSlug") tenantSlug: string,
    @Param("roleSlug") roleSlug: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.rbac.deleteCustomRole(tenant.id, roleSlug);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "role.deleted",
      resourceType: "custom_role",
      resourceId: roleSlug,
    });
    return { deleted: true };
  }
}
