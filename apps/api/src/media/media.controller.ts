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
import type {
  AuditService,
  CmsService,
  MediaAssetStatus,
  MediaService,
  schema,
} from "@lubarchy/core";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import {
  TenantAuthGuard,
  getActorInfo,
  type AuthenticatedRequest,
} from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE, MEDIA_SERVICE } from "../cms/cms.module.js";
import { getS3Config } from "./s3-config.js";

interface CreateFolderBody {
  name: string;
  parentId?: string | null;
}

interface RequestUploadBody {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  folderId?: string | null;
  altText?: string | null;
  tags?: string[];
}

interface ConfirmUploadBody {
  width?: number | null;
  height?: number | null;
  altText?: string | null;
  focalPoint?: schema.MediaFocalPoint | null;
  tags?: string[];
}

interface UpdateAssetBody {
  folderId?: string | null;
  width?: number | null;
  height?: number | null;
  altText?: string | null;
  focalPoint?: schema.MediaFocalPoint | null;
  tags?: string[];
}

@Controller("tenants/:tenantSlug/media")
@UseGuards(TenantAuthGuard)
export class MediaController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(MEDIA_SERVICE) private readonly media: MediaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  @Get("folders")
  @RequirePermission("media:read")
  async listFolders(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const folders = await this.media.listFolders(tenant.id);
    return { folders };
  }

  @Post("folders")
  @HttpCode(201)
  @RequirePermission("media:write")
  async createFolder(
    @Param("tenantSlug") tenantSlug: string,
    @Body() body: CreateFolderBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const folder = await this.media.createFolder(tenant.id, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media_folder.created",
      resourceType: "media_folder",
      resourceId: folder.id,
      metadata: { path: folder.path },
    });
    return { folder };
  }

  @Delete("folders/:folderId")
  @RequirePermission("media:delete")
  async deleteFolder(
    @Param("tenantSlug") tenantSlug: string,
    @Param("folderId") folderId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.media.deleteFolder(tenant.id, folderId);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media_folder.deleted",
      resourceType: "media_folder",
      resourceId: folderId,
    });
    return { deleted: true };
  }

  @Get("assets")
  @RequirePermission("media:read")
  async listAssets(
    @Param("tenantSlug") tenantSlug: string,
    @Query("folderId") folderId?: string,
    @Query("tag") tag?: string,
    @Query("status") status?: MediaAssetStatus,
    @Query("search") search?: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const assets = await this.media.listAssets(tenant.id, {
      folderId: folderId === "null" ? null : folderId || undefined,
      tag: tag || undefined,
      status: status || undefined,
      search: search || undefined,
    });
    return { assets };
  }

  @Post("assets/upload-url")
  @HttpCode(201)
  @RequirePermission("media:write")
  async requestUpload(
    @Param("tenantSlug") tenantSlug: string,
    @Body() body: RequestUploadBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const { actorId, actorType } = getActorInfo(req);
    const result = await this.media.requestUpload(
      tenant.id,
      { ...body, actorId, actorType },
      getS3Config(),
    );
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media.upload_requested",
      resourceType: "media_asset",
      resourceId: result.asset.id,
      metadata: { filename: result.asset.filename, mimeType: result.asset.mimeType },
    });
    return result;
  }

  @Post("assets/:assetId/confirm")
  @HttpCode(200)
  @RequirePermission("media:write")
  async confirmUpload(
    @Param("tenantSlug") tenantSlug: string,
    @Param("assetId") assetId: string,
    @Body() body?: ConfirmUploadBody,
    @Req() req?: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const asset = await this.media.confirmUpload(tenant.id, assetId, body);
    const { actorId, actorType } = req ? getActorInfo(req) : { actorId: null, actorType: "system" as const };
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media.confirmed",
      resourceType: "media_asset",
      resourceId: asset.id,
    });
    return { asset };
  }

  @Get("assets/:assetId")
  @RequirePermission("media:read")
  async getAsset(@Param("tenantSlug") tenantSlug: string, @Param("assetId") assetId: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return this.media.getAssetWithUrls(tenant.id, assetId, getS3Config());
  }

  @Patch("assets/:assetId")
  @RequirePermission("media:write")
  async updateAsset(
    @Param("tenantSlug") tenantSlug: string,
    @Param("assetId") assetId: string,
    @Body() body: UpdateAssetBody,
    @Req() req: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const asset = await this.media.updateAsset(tenant.id, assetId, body);
    const { actorId, actorType } = getActorInfo(req);
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media.updated",
      resourceType: "media_asset",
      resourceId: asset.id,
    });
    return { asset };
  }

  @Get("assets/:assetId/usage")
  @RequirePermission("media:read")
  async getAssetUsage(
    @Param("tenantSlug") tenantSlug: string,
    @Param("assetId") assetId: string,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return this.media.getAssetUsage(tenant.id, assetId);
  }

  @Delete("assets/:assetId")
  @RequirePermission("media:delete")
  async deleteAsset(
    @Param("tenantSlug") tenantSlug: string,
    @Param("assetId") assetId: string,
    @Query("force") force?: string,
    @Req() req?: AuthenticatedRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.media.deleteAsset(tenant.id, assetId, { force: force === "true" });
    const { actorId, actorType } = req ? getActorInfo(req) : { actorId: null, actorType: "system" as const };
    await this.audit.record(tenant.id, {
      actorId,
      actorType,
      action: "media.deleted",
      resourceType: "media_asset",
      resourceId: assetId,
      metadata: { force: force === "true" },
    });
    return { deleted: true };
  }
}
