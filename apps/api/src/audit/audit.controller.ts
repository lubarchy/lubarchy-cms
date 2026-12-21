import { Controller, Get, Inject, Param, Query, UseGuards } from "@nestjs/common";
import type { AuditService, CmsService } from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import { TenantAuthGuard } from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE } from "../cms/cms.module.js";

@Controller("tenants/:tenantSlug/audit-logs")
@UseGuards(TenantAuthGuard)
export class AuditController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission("audit:read")
  async list(
    @Param("tenantSlug") tenantSlug: string,
    @Query("action") action?: string,
    @Query("resourceType") resourceType?: string,
    @Query("actorId") actorId?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const logs = await this.audit.list(tenant.id, {
      action: action || undefined,
      resourceType: resourceType || undefined,
      actorId: actorId || undefined,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
    return { logs };
  }
}
