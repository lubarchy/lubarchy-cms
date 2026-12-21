import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { ApiKeyService, AuditService, CmsService } from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { API_KEY_SERVICE, AUDIT_SERVICE, CMS_SERVICE } from "../cms/cms.module.js";

interface CreateApiKeyBody {
  name: string;
  scopes: string[];
  expiresAt?: string | null;
}

@Controller("tenants/:tenantSlug/api-keys")
@UseGuards(TenantAuthGuard)
export class ApiKeysController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(API_KEY_SERVICE) private readonly apiKeys: ApiKeyService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission("api_keys:manage")
  async list(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const apiKeys = await this.apiKeys.listKeys(tenant.id);
    return { apiKeys };
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("api_keys:manage")
  async create(
    @Param("tenantSlug") tenantSlug: string,
    @Body() body: CreateApiKeyBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const result = await this.apiKeys.createKey(tenant.id, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "api_key.created",
      resourceType: "api_key",
      resourceId: result.apiKey.id,
      metadata: { name: result.apiKey.name, scopes: result.apiKey.scopes },
    });
    return result;
  }

  @Delete(":apiKeyId")
  @RequirePermission("api_keys:manage")
  async revoke(
    @Param("tenantSlug") tenantSlug: string,
    @Param("apiKeyId") apiKeyId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.apiKeys.revokeKey(tenant.id, apiKeyId);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "api_key.revoked",
      resourceType: "api_key",
      resourceId: apiKeyId,
    });
    return { deleted: true };
  }
}
