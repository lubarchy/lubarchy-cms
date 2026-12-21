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
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  CoreValidationError,
  type AuditService,
  type CmsService,
  type ContentStatus,
  type RbacService,
} from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE, RBAC_SERVICE } from "../cms/cms.module.js";
import { getPreviewSecret } from "../preview/preview-secret.js";

interface CreateEntryBody {
  translationGroupId?: string;
  locale?: string;
  status?: ContentStatus;
  scheduledAt?: string | null;
  note?: string;
  data: Record<string, unknown>;
}

interface UpdateEntryBody {
  locale?: string;
  status?: ContentStatus;
  scheduledAt?: string | null;
  note?: string;
  data?: Record<string, unknown>;
}

interface RollbackBody {
  version: number;
}

interface PreviewTokenBody {
  ttlSeconds?: number;
}

function parseOptionalInt(value: string | undefined, field: string): number | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new CoreValidationError(`Query parameter "${field}" must be a non-negative integer`);
  }
  return parsed;
}

function parseRequiredPositiveInt(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new CoreValidationError(`Parameter "${field}" must be a positive integer`);
  }
  return parsed;
}

@Controller("tenants/:tenantSlug/content/:contentTypeSlug")
@UseGuards(TenantAuthGuard)
export class EntriesController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(RBAC_SERVICE) private readonly rbac: RbacService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission("content:read")
  async list(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Query("status") status?: ContentStatus,
    @Query("locale") locale?: string,
    @Query("fallback") fallback?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const entries = await this.cms.listEntries(tenant.id, contentTypeSlug, {
      status,
      locale,
      fallback: fallback === "true",
      limit: parseOptionalInt(limit, "limit"),
      offset: parseOptionalInt(offset, "offset"),
    });
    return { entries };
  }

  @Post()
  @HttpCode(201)
  @RequirePermission("content:write")
  async create(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Body() body: CreateEntryBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const { actorId, actorType, actor } = getActorInfo(req);

    if (body.status === "published") {
      await this.rbac.assertPermission(tenant.id, actor, {
        action: "content:publish",
        contentTypeSlug,
        locale: body.locale,
      });
    }

    const entry = await this.cms.createEntry(tenant.id, contentTypeSlug, {
      ...body,
      actorId,
      actorType,
    });
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: body.status === "published" ? "entry.published" : "entry.created",
      resourceType: "content_entry",
      resourceId: entry.id,
      metadata: { contentTypeSlug, locale: entry.locale, status: entry.status },
    });
    return { entry };
  }

  @Get(":entryId")
  @RequirePermission("content:read")
  async get(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const entry = await this.cms.getEntry(tenant.id, contentTypeSlug, entryId);
    return { entry };
  }

  @Patch(":entryId")
  @RequirePermission("content:write")
  async update(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Body() body: UpdateEntryBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const { actorId, actorType, actor } = getActorInfo(req);

    if (body.status === "published") {
      await this.rbac.assertPermission(tenant.id, actor, {
        action: "content:publish",
        contentTypeSlug,
        locale: body.locale,
      });
    }

    const entry = await this.cms.updateEntry(tenant.id, contentTypeSlug, entryId, {
      ...body,
      actorId,
      actorType,
    });
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: body.status === "published" ? "entry.published" : "entry.updated",
      resourceType: "content_entry",
      resourceId: entry.id,
      metadata: { contentTypeSlug, version: entry.version, status: entry.status },
    });
    return { entry };
  }

  @Delete(":entryId")
  @RequirePermission("content:delete")
  async remove(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const { actorId, actorType } = getActorInfo(req);
    await this.cms.deleteEntry(tenant.id, contentTypeSlug, entryId, actorId);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "entry.deleted",
      resourceType: "content_entry",
      resourceId: entryId,
      metadata: { contentTypeSlug },
    });
    return { deleted: true };
  }

  @Get(":entryId/versions")
  @RequirePermission("content:read")
  async listVersions(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const versions = await this.cms.listEntryVersions(tenant.id, contentTypeSlug, entryId);
    return { versions };
  }

  @Get(":entryId/versions/diff")
  @RequirePermission("content:read")
  async diffVersions(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const fromVersion = parseRequiredPositiveInt(from, "from");
    const toVersion = parseRequiredPositiveInt(to, "to");
    return this.cms.diffEntryVersions(tenant.id, contentTypeSlug, entryId, fromVersion, toVersion);
  }

  @Post(":entryId/rollback")
  @HttpCode(200)
  @RequirePermission("content:write")
  async rollback(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Body() body: RollbackBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const { actorId, actorType } = getActorInfo(req);
    const version = parseRequiredPositiveInt(body?.version, "version");
    const entry = await this.cms.rollbackEntry(
      tenant.id,
      contentTypeSlug,
      entryId,
      version,
      actorId,
      actorType,
    );
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "entry.rolled_back",
      resourceType: "content_entry",
      resourceId: entry.id,
      metadata: { contentTypeSlug, targetVersion: version, newVersion: entry.version },
    });
    return { entry };
  }

  @Get(":entryId/translations")
  @RequirePermission("content:read")
  async listTranslations(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return this.cms.listEntryTranslations(tenant.id, contentTypeSlug, entryId);
  }

  @Post(":entryId/preview-token")
  @HttpCode(200)
  @RequirePermission("content:write")
  async createPreviewToken(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Body() body?: PreviewTokenBody,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const result = await this.cms.createPreviewToken(
      tenant.id,
      contentTypeSlug,
      entryId,
      getPreviewSecret(),
      body?.ttlSeconds,
    );
    return {
      token: result.token,
      expiresAt: result.expiresAt,
      previewUrl: `/preview?token=${encodeURIComponent(result.token)}`,
    };
  }
}
