import { randomUUID } from "node:crypto";
import type { MediaFocalPoint } from "../db/schema/media.js";
import { CoreConflictError, CoreNotFoundError, CoreValidationError } from "../errors.js";
import { attributedUserId } from "./attribution.js";
import {
  buildTenantStorageKey,
  presignS3Url,
  type PresignedUrlResult,
  type S3PresignConfig,
} from "../media/s3-presigner.js";
import type {
  AuditActorType,
  CmsRepository,
  ListMediaAssetsFilter,
  MediaAssetRecord,
  MediaFolderRecord,
  MediaUsageReference,
} from "../repositories/cms-repository.js";

export const ALLOWED_MEDIA_MIME_TYPES = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/wav",
  "application/pdf",
  "text/plain",
]);

export const MAX_MEDIA_SIZE_BYTES = 100 * 1024 * 1024;

function normalizeTags(tags?: string[]): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function validateFocalPoint(focalPoint: MediaFocalPoint | null | undefined): void {
  if (focalPoint === undefined || focalPoint === null) return;
  if (
    typeof focalPoint.x !== "number" ||
    typeof focalPoint.y !== "number" ||
    !Number.isFinite(focalPoint.x) ||
    !Number.isFinite(focalPoint.y) ||
    focalPoint.x < 0 ||
    focalPoint.x > 1 ||
    focalPoint.y < 0 ||
    focalPoint.y > 1
  ) {
    throw new CoreValidationError("focalPoint coordinates x and y must be between 0 and 1");
  }
}

function validatePositiveInt(value: number | null | undefined, label: string): void {
  if (value === undefined || value === null) return;
  if (!Number.isInteger(value) || value < 1) {
    throw new CoreValidationError(`${label} must be a positive integer`);
  }
}

export class MediaService {
  constructor(private readonly repo: CmsRepository) {}

  async createFolder(
    tenantId: string,
    input: { name: string; parentId?: string | null },
  ): Promise<MediaFolderRecord> {
    const name = input.name?.trim() ?? "";
    if (name.length < 1 || name.length > 80 || name.includes("/")) {
      throw new CoreValidationError("Folder name must be 1-80 characters and cannot contain '/'");
    }

    let parentPath = "";
    const parentId = input.parentId ?? null;
    if (parentId) {
      const parent = await this.repo.getMediaFolderById(tenantId, parentId);
      if (!parent) {
        throw new CoreNotFoundError(`Parent folder "${parentId}" not found`);
      }
      parentPath = parent.path;
    }

    const segment = name
      .toLowerCase()
      .replaceAll(/\s+/g, "-")
      .replace(/[^a-z0-9\u0600-\u06ff._-]/g, "");
    const path = `${parentPath}/${segment || name}`;

    return this.repo.createMediaFolder(tenantId, {
      parentId,
      name,
      path,
    });
  }

  async listFolders(tenantId: string): Promise<MediaFolderRecord[]> {
    return this.repo.listMediaFolders(tenantId);
  }

  async deleteFolder(tenantId: string, folderId: string): Promise<void> {
    const deleted = await this.repo.deleteMediaFolder(tenantId, folderId);
    if (!deleted) {
      throw new CoreNotFoundError(`Media folder "${folderId}" not found`);
    }
  }

  async requestUpload(
    tenantId: string,
    input: {
      filename: string;
      mimeType: string;
      sizeBytes: number;
      folderId?: string | null;
      altText?: string | null;
      tags?: string[];
      actorId?: string | null;
      actorType?: AuditActorType;
    },
    s3Config: S3PresignConfig,
  ): Promise<{ asset: MediaAssetRecord; upload: PresignedUrlResult }> {
    const filename = input.filename?.trim() ?? "";
    if (!filename) {
      throw new CoreValidationError("filename is required");
    }

    const mimeType = input.mimeType?.trim().toLowerCase() ?? "";
    if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
      throw new CoreValidationError(`MIME type "${input.mimeType}" is not allowed`);
    }

    if (
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes < 1 ||
      input.sizeBytes > MAX_MEDIA_SIZE_BYTES
    ) {
      throw new CoreValidationError(
        `sizeBytes must be an integer between 1 and ${MAX_MEDIA_SIZE_BYTES}`,
      );
    }

    const folderId = input.folderId ?? null;
    if (folderId) {
      const folder = await this.repo.getMediaFolderById(tenantId, folderId);
      if (!folder) {
        throw new CoreNotFoundError(`Media folder "${folderId}" not found`);
      }
    }

    const assetId = randomUUID();
    const storageKey = buildTenantStorageKey(tenantId, assetId, filename);

    const asset = await this.repo.createMediaAsset(tenantId, {
      id: assetId,
      folderId,
      storageKey,
      filename,
      mimeType,
      sizeBytes: input.sizeBytes,
      altText: input.altText?.trim() || null,
      tags: normalizeTags(input.tags),
      status: "pending",
      uploadedBy: attributedUserId(input.actorId, input.actorType),
    });

    const upload = presignS3Url({
      ...s3Config,
      method: "PUT",
      key: storageKey,
      contentType: mimeType,
    });

    return { asset, upload };
  }

  async confirmUpload(
    tenantId: string,
    assetId: string,
    input?: {
      width?: number | null;
      height?: number | null;
      altText?: string | null;
      focalPoint?: MediaFocalPoint | null;
      tags?: string[];
    },
  ): Promise<MediaAssetRecord> {
    await this.getAsset(tenantId, assetId);
    validatePositiveInt(input?.width, "width");
    validatePositiveInt(input?.height, "height");
    validateFocalPoint(input?.focalPoint);

    const updated = await this.repo.updateMediaAsset(tenantId, assetId, {
      width: input?.width,
      height: input?.height,
      altText: input?.altText !== undefined ? input.altText?.trim() || null : undefined,
      focalPoint: input?.focalPoint,
      tags: input?.tags !== undefined ? normalizeTags(input.tags) : undefined,
      status: "ready",
    });

    if (!updated) {
      throw new CoreNotFoundError(`Media asset "${assetId}" not found`);
    }
    return updated;
  }

  async listAssets(
    tenantId: string,
    filter?: ListMediaAssetsFilter,
  ): Promise<MediaAssetRecord[]> {
    return this.repo.listMediaAssets(tenantId, filter);
  }

  async getAsset(tenantId: string, assetId: string): Promise<MediaAssetRecord> {
    const asset = await this.repo.getMediaAssetById(tenantId, assetId);
    if (!asset) {
      throw new CoreNotFoundError(`Media asset "${assetId}" not found`);
    }
    return asset;
  }

  async getAssetWithUrls(
    tenantId: string,
    assetId: string,
    s3Config: S3PresignConfig,
  ): Promise<{
    asset: MediaAssetRecord;
    downloadUrl: string;
    usage: { assetId: string; usageCount: number; references: MediaUsageReference[] };
  }> {
    const asset = await this.getAsset(tenantId, assetId);
    const signed = presignS3Url({
      ...s3Config,
      method: "GET",
      key: asset.storageKey,
    });
    const usage = await this.getAssetUsage(tenantId, assetId);
    return { asset, downloadUrl: signed.url, usage };
  }

  async updateAsset(
    tenantId: string,
    assetId: string,
    patch: {
      folderId?: string | null;
      width?: number | null;
      height?: number | null;
      altText?: string | null;
      focalPoint?: MediaFocalPoint | null;
      tags?: string[];
    },
  ): Promise<MediaAssetRecord> {
    await this.getAsset(tenantId, assetId);

    if (patch.folderId) {
      const folder = await this.repo.getMediaFolderById(tenantId, patch.folderId);
      if (!folder) {
        throw new CoreNotFoundError(`Media folder "${patch.folderId}" not found`);
      }
    }

    validatePositiveInt(patch.width, "width");
    validatePositiveInt(patch.height, "height");
    validateFocalPoint(patch.focalPoint);

    const updated = await this.repo.updateMediaAsset(tenantId, assetId, {
      folderId: patch.folderId,
      width: patch.width,
      height: patch.height,
      altText: patch.altText !== undefined ? patch.altText?.trim() || null : undefined,
      focalPoint: patch.focalPoint,
      tags: patch.tags !== undefined ? normalizeTags(patch.tags) : undefined,
    });
    if (!updated) {
      throw new CoreNotFoundError(`Media asset "${assetId}" not found`);
    }
    return updated;
  }

  async getAssetUsage(
    tenantId: string,
    assetId: string,
  ): Promise<{ assetId: string; usageCount: number; references: MediaUsageReference[] }> {
    await this.getAsset(tenantId, assetId);
    const references = await this.repo.findMediaUsage(tenantId, assetId);
    return {
      assetId,
      usageCount: references.length,
      references,
    };
  }

  async deleteAsset(
    tenantId: string,
    assetId: string,
    options?: { force?: boolean },
  ): Promise<void> {
    const usage = await this.getAssetUsage(tenantId, assetId);
    if (usage.usageCount > 0 && !options?.force) {
      throw new CoreConflictError("Media asset is currently referenced by content entries", {
        usageCount: usage.usageCount,
        references: usage.references,
      });
    }

    const deleted = await this.repo.deleteMediaAsset(tenantId, assetId);
    if (!deleted) {
      throw new CoreNotFoundError(`Media asset "${assetId}" not found`);
    }
  }
}
