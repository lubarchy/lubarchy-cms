import { Body, Controller, Get, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import {
  CoreValidationError,
  type AuditService,
  type CmsService,
  type WebhookDispatcher,
} from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE, WEBHOOK_DISPATCHER } from "../cms/cms.module.js";

interface ConfigurePluginBody {
  enabled: boolean;
  settings?: Record<string, unknown>;
}

@Controller("tenants/:tenantSlug/plugins")
@UseGuards(TenantAuthGuard)
export class TenantPluginsController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(WEBHOOK_DISPATCHER) private readonly dispatcher: WebhookDispatcher,
  ) {}

  @Get()
  @RequirePermission("plugins:manage")
  async list(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const plugins = await this.cms.listTenantPlugins(tenant.id);
    return { plugins };
  }

  @Get("webhooks/deliveries")
  @RequirePermission("plugins:manage")
  async listWebhookDeliveries(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return { deliveries: this.dispatcher.getDeliveryLogs(tenant.id) };
  }

  @Put(":pluginId")
  @RequirePermission("plugins:manage")
  async configure(
    @Param("tenantSlug") tenantSlug: string,
    @Param("pluginId") pluginId: string,
    @Body() body: ConfigurePluginBody,
    @Req() req: AuthenticatedRequest,
  ) {
    if (typeof body?.enabled !== "boolean") {
      throw new CoreValidationError('"enabled" must be a boolean');
    }
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const plugin = await this.cms.configureTenantPlugin(tenant.id, pluginId, {
      enabled: body.enabled,
      settings: body.settings,
    });
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "plugin.configured",
      resourceType: "tenant_plugin",
      resourceId: pluginId,
      metadata: { enabled: plugin.enabled },
    });
    return { plugin };
  }
}
