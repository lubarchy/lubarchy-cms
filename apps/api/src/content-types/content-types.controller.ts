import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { AuditService, CmsService, ContentTypeKind, schema } from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE } from "../cms/cms.module.js";

interface CreateContentTypeBody {
  slug: string;
  name: string;
  kind?: ContentTypeKind;
  fields: schema.FieldSchemaConfig[];
}

interface UpdateContentTypeBody {
  name?: string;
  kind?: ContentTypeKind;
  fields?: schema.FieldSchemaConfig[];
}

@Controller("tenants/:tenantSlug/content-types")
@UseGuards(TenantAuthGuard)
export class ContentTypesController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission("content:read")
  async list(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentTypes = await this.cms.listContentTypes(tenant.id);
    return { contentTypes };
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("content:write")
  async create(
    @Param("tenantSlug") tenantSlug: string,
    @Body() body: CreateContentTypeBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentType = await this.cms.createContentType(tenant.id, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "content_type.created",
      resourceType: "content_type",
      resourceId: contentType.slug,
      metadata: { kind: contentType.kind, fieldCount: contentType.fields.length },
    });
    return { contentType };
  }

  @Get(":slug")
  @RequirePermission("content:read")
  async get(@Param("tenantSlug") tenantSlug: string, @Param("slug") slug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentType = await this.cms.getContentType(tenant.id, slug);
    return { contentType };
  }

  @Patch(":slug")
  @RequirePermission("content:write")
  async update(
    @Param("tenantSlug") tenantSlug: string,
    @Param("slug") slug: string,
    @Body() body: UpdateContentTypeBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentType = await this.cms.updateContentType(tenant.id, slug, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "content_type.updated",
      resourceType: "content_type",
      resourceId: contentType.slug,
    });
    return { contentType };
  }

  @Delete(":slug")
  @RequirePermission("content:delete")
  async remove(
    @Param("tenantSlug") tenantSlug: string,
    @Param("slug") slug: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.cms.deleteContentType(tenant.id, slug);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "content_type.deleted",
      resourceType: "content_type",
      resourceId: slug,
    });
    return { deleted: true };
  }
}
