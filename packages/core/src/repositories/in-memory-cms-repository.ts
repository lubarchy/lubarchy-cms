import { randomUUID } from "node:crypto";
import { CoreConflictError } from "../errors.js";
import { collectMediaUsageFromEntries } from "../media/usage-finder.js";
import type { TenantRole } from "../rbac/rbac.js";
import type {
  ApiKeyRecord,
  AuditLogRecord,
  AuthSessionRecord,
  CmsRepository,
  ContentEntryRecord,
  ContentEntryVersionRecord,
  ContentTypeRecord,
  CreateApiKeyInput,
  CreateAuditLogInput,
  CreateContentTypeInput,
  CreateEntryInput,
  CreateEntryVersionInput,
  CreateMediaAssetInput,
  CreateMediaFolderInput,
  CreateTenantInput,
  CustomRoleRecord,
  ListAuditLogsFilter,
  ListEntriesFilter,
  ListMediaAssetsFilter,
  MediaAssetRecord,
  MediaFolderRecord,
  MediaUsageReference,
  TenantMemberRecord,
  TenantPluginRecord,
  TenantRecord,
  UpdateContentTypeInput,
  UpdateEntryInput,
  UpdateMediaAssetInput,
} from "./cms-repository.js";

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class InMemoryCmsRepository implements CmsRepository {
  private readonly tenants = new Map<string, TenantRecord>();
  private readonly contentTypes = new Map<string, ContentTypeRecord>();
  private readonly entries = new Map<string, ContentEntryRecord>();
  private readonly versions = new Map<string, ContentEntryVersionRecord>();
  private readonly tenantPlugins = new Map<string, TenantPluginRecord>();
  private readonly mediaFolders = new Map<string, MediaFolderRecord>();
  private readonly mediaAssets = new Map<string, MediaAssetRecord>();
  private readonly apiKeys = new Map<string, ApiKeyRecord>();
  private readonly members = new Map<string, TenantMemberRecord>();
  private readonly roles = new Map<string, CustomRoleRecord>();
  private readonly logs: AuditLogRecord[] = [];
  private readonly authSessions = new Map<string, AuthSessionRecord>();
  private readonly users = new Map<string, { id: string; name: string; email: string }>();

  /** Test helper: registers a Better Auth user so it can be referenced like in Postgres. */
  seedUser(record: { id: string; name: string; email: string }): void {
    this.users.set(record.id, clone(record));
  }

  seedAuthSession(record: AuthSessionRecord): void {
    this.seedUser({ id: record.userId, name: record.name, email: record.email });
    this.authSessions.set(record.token, clone(record));
  }

  /**
   * Mirrors the Postgres foreign keys to "user"."id" (created_by, updated_by,
   * uploaded_by, tenant_members.user_id) so in-memory tests fail the same way.
   */
  private assertUserReference(column: string, userId: string | null | undefined): void {
    if (userId == null) return;
    if (!this.users.has(userId)) {
      throw new Error(
        `Foreign key violation: ${column} references user "${userId}", which does not exist`,
      );
    }
  }

  async userExists(userId: string): Promise<boolean> {
    return this.users.has(userId);
  }

  async createTenant(input: CreateTenantInput): Promise<TenantRecord> {
    for (const existing of this.tenants.values()) {
      if (existing.slug === input.slug) {
        throw new CoreConflictError(`Tenant with slug "${input.slug}" already exists`);
      }
    }
    const now = new Date();
    const record: TenantRecord = {
      id: randomUUID(),
      slug: input.slug,
      name: input.name,
      defaultLocale: input.defaultLocale,
      locales: [...input.locales],
      createdAt: now,
      updatedAt: now,
    };
    this.tenants.set(record.id, record);
    return clone(record);
  }

  async getTenantById(id: string): Promise<TenantRecord | null> {
    const record = this.tenants.get(id);
    return record ? clone(record) : null;
  }

  async getTenantBySlug(slug: string): Promise<TenantRecord | null> {
    for (const record of this.tenants.values()) {
      if (record.slug === slug) return clone(record);
    }
    return null;
  }

  async listTenants(): Promise<TenantRecord[]> {
    return Array.from(this.tenants.values())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(clone);
  }

  async listTenantsForUser(userId: string): Promise<TenantRecord[]> {
    return Array.from(this.tenants.values())
      .filter((tenant) => this.members.has(`${tenant.id}:${userId}`))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(clone);
  }

  async createContentType(
    tenantId: string,
    input: CreateContentTypeInput,
  ): Promise<ContentTypeRecord> {
    for (const existing of this.contentTypes.values()) {
      if (existing.tenantId === tenantId && existing.slug === input.slug) {
        throw new CoreConflictError(
          `Content type with slug "${input.slug}" already exists for this tenant`,
        );
      }
    }
    const now = new Date();
    const record: ContentTypeRecord = {
      id: randomUUID(),
      tenantId,
      slug: input.slug,
      name: input.name,
      kind: input.kind,
      fields: clone(input.fields),
      createdAt: now,
      updatedAt: now,
    };
    this.contentTypes.set(record.id, record);
    return clone(record);
  }

  async getContentTypeBySlug(tenantId: string, slug: string): Promise<ContentTypeRecord | null> {
    for (const record of this.contentTypes.values()) {
      if (record.tenantId === tenantId && record.slug === slug) {
        return clone(record);
      }
    }
    return null;
  }

  async getContentTypeById(tenantId: string, id: string): Promise<ContentTypeRecord | null> {
    const record = this.contentTypes.get(id);
    if (!record || record.tenantId !== tenantId) return null;
    return clone(record);
  }

  async listContentTypes(tenantId: string): Promise<ContentTypeRecord[]> {
    return Array.from(this.contentTypes.values())
      .filter((record) => record.tenantId === tenantId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(clone);
  }

  async updateContentType(
    tenantId: string,
    slug: string,
    patch: UpdateContentTypeInput,
  ): Promise<ContentTypeRecord | null> {
    for (const record of this.contentTypes.values()) {
      if (record.tenantId === tenantId && record.slug === slug) {
        const updated: ContentTypeRecord = {
          ...record,
          name: patch.name ?? record.name,
          kind: patch.kind ?? record.kind,
          fields: patch.fields ? clone(patch.fields) : record.fields,
          updatedAt: new Date(),
        };
        this.contentTypes.set(record.id, updated);
        return clone(updated);
      }
    }
    return null;
  }

  private deleteVersionsForEntry(tenantId: string, entryId: string): void {
    for (const [versionId, version] of this.versions.entries()) {
      if (version.tenantId === tenantId && version.entryId === entryId) {
        this.versions.delete(versionId);
      }
    }
  }

  async deleteContentType(tenantId: string, slug: string): Promise<boolean> {
    for (const [id, record] of this.contentTypes.entries()) {
      if (record.tenantId === tenantId && record.slug === slug) {
        this.contentTypes.delete(id);
        for (const [entryId, entry] of this.entries.entries()) {
          if (entry.tenantId === tenantId && entry.contentTypeId === id) {
            this.deleteVersionsForEntry(tenantId, entryId);
            this.entries.delete(entryId);
          }
        }
        return true;
      }
    }
    return false;
  }

  async createEntry(tenantId: string, input: CreateEntryInput): Promise<ContentEntryRecord> {
    this.assertUserReference("content_entries.created_by", input.createdBy);
    const translationGroupId = input.translationGroupId ?? randomUUID();

    for (const existing of this.entries.values()) {
      if (
        existing.tenantId === tenantId &&
        existing.contentTypeId === input.contentTypeId &&
        existing.translationGroupId === translationGroupId &&
        existing.locale === input.locale
      ) {
        throw new CoreConflictError(
          `An entry for translation group "${translationGroupId}" already exists for locale "${input.locale}"`,
        );
      }
    }

    const now = new Date();
    const record: ContentEntryRecord = {
      id: randomUUID(),
      tenantId,
      contentTypeId: input.contentTypeId,
      translationGroupId,
      locale: input.locale,
      status: input.status,
      scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      data: clone(input.data),
      version: 1,
      publishedAt: input.publishedAt ? new Date(input.publishedAt) : null,
      createdBy: input.createdBy,
      updatedBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };
    this.entries.set(record.id, record);
    return clone(record);
  }

  async getEntryById(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
  ): Promise<ContentEntryRecord | null> {
    const record = this.entries.get(entryId);
    if (!record || record.tenantId !== tenantId || record.contentTypeId !== contentTypeId) {
      return null;
    }
    return clone(record);
  }

  async listEntries(
    tenantId: string,
    contentTypeId: string,
    filter?: ListEntriesFilter,
  ): Promise<ContentEntryRecord[]> {
    let items = Array.from(this.entries.values()).filter(
      (record) => record.tenantId === tenantId && record.contentTypeId === contentTypeId,
    );
    if (filter?.status !== undefined) {
      items = items.filter((record) => record.status === filter.status);
    }
    if (filter?.locale !== undefined) {
      items = items.filter((record) => record.locale === filter.locale);
    }
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const start = filter?.offset ?? 0;
    const end = filter?.limit !== undefined ? start + filter.limit : undefined;
    return items.slice(start, end).map(clone);
  }

  async listEntriesByTranslationGroup(
    tenantId: string,
    contentTypeId: string,
    translationGroupId: string,
  ): Promise<ContentEntryRecord[]> {
    return Array.from(this.entries.values())
      .filter(
        (record) =>
          record.tenantId === tenantId &&
          record.contentTypeId === contentTypeId &&
          record.translationGroupId === translationGroupId,
      )
      .sort((a, b) => a.locale.localeCompare(b.locale))
      .map(clone);
  }

  async listDueScheduledEntries(now: Date): Promise<ContentEntryRecord[]> {
    return Array.from(this.entries.values())
      .filter(
        (record) =>
          record.status === "scheduled" &&
          record.scheduledAt !== null &&
          record.scheduledAt.getTime() <= now.getTime(),
      )
      .map(clone);
  }

  async updateEntry(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
    patch: UpdateEntryInput,
  ): Promise<ContentEntryRecord | null> {
    this.assertUserReference("content_entries.updated_by", patch.updatedBy);
    const record = this.entries.get(entryId);
    if (!record || record.tenantId !== tenantId || record.contentTypeId !== contentTypeId) {
      return null;
    }
    const updated: ContentEntryRecord = {
      ...record,
      locale: patch.locale ?? record.locale,
      status: patch.status ?? record.status,
      scheduledAt:
        patch.scheduledAt !== undefined
          ? patch.scheduledAt
            ? new Date(patch.scheduledAt)
            : null
          : record.scheduledAt,
      data: patch.data ? clone(patch.data) : record.data,
      version: patch.version,
      publishedAt: patch.publishedAt !== undefined ? patch.publishedAt : record.publishedAt,
      updatedBy: patch.updatedBy !== undefined ? patch.updatedBy : record.updatedBy,
      updatedAt: new Date(),
    };
    this.entries.set(entryId, updated);
    return clone(updated);
  }

  async deleteEntry(tenantId: string, contentTypeId: string, entryId: string): Promise<boolean> {
    const record = this.entries.get(entryId);
    if (!record || record.tenantId !== tenantId || record.contentTypeId !== contentTypeId) {
      return false;
    }
    this.deleteVersionsForEntry(tenantId, entryId);
    return this.entries.delete(entryId);
  }

  async createEntryVersion(
    tenantId: string,
    input: CreateEntryVersionInput,
  ): Promise<ContentEntryVersionRecord> {
    this.assertUserReference("content_entry_versions.created_by", input.createdBy);
    for (const existing of this.versions.values()) {
      if (
        existing.tenantId === tenantId &&
        existing.entryId === input.entryId &&
        existing.version === input.version
      ) {
        throw new CoreConflictError(
          `Version ${input.version} already exists for entry "${input.entryId}"`,
        );
      }
    }
    const record: ContentEntryVersionRecord = {
      id: randomUUID(),
      tenantId,
      entryId: input.entryId,
      version: input.version,
      status: input.status,
      locale: input.locale,
      data: clone(input.data),
      note: input.note ?? null,
      createdBy: input.createdBy,
      createdAt: new Date(),
    };
    this.versions.set(record.id, record);
    return clone(record);
  }

  async listEntryVersions(
    tenantId: string,
    entryId: string,
  ): Promise<ContentEntryVersionRecord[]> {
    return Array.from(this.versions.values())
      .filter((record) => record.tenantId === tenantId && record.entryId === entryId)
      .sort((a, b) => b.version - a.version)
      .map(clone);
  }

  async getEntryVersion(
    tenantId: string,
    entryId: string,
    version: number,
  ): Promise<ContentEntryVersionRecord | null> {
    for (const record of this.versions.values()) {
      if (
        record.tenantId === tenantId &&
        record.entryId === entryId &&
        record.version === version
      ) {
        return clone(record);
      }
    }
    return null;
  }

  async listTenantPlugins(tenantId: string): Promise<TenantPluginRecord[]> {
    return Array.from(this.tenantPlugins.values())
      .filter((record) => record.tenantId === tenantId)
      .map(clone);
  }

  async upsertTenantPlugin(
    tenantId: string,
    pluginId: string,
    enabled: boolean,
    settings: Record<string, unknown>,
  ): Promise<TenantPluginRecord> {
    const key = `${tenantId}:${pluginId}`;
    const existing = this.tenantPlugins.get(key);
    const record: TenantPluginRecord = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      pluginId,
      enabled,
      settings: clone(settings),
      updatedAt: new Date(),
    };
    this.tenantPlugins.set(key, record);
    return clone(record);
  }

  async createMediaFolder(
    tenantId: string,
    input: CreateMediaFolderInput,
  ): Promise<MediaFolderRecord> {
    for (const existing of this.mediaFolders.values()) {
      if (existing.tenantId === tenantId && existing.path === input.path) {
        throw new CoreConflictError(`Media folder path "${input.path}" already exists for this tenant`);
      }
    }
    const record: MediaFolderRecord = {
      id: randomUUID(),
      tenantId,
      parentId: input.parentId,
      name: input.name,
      path: input.path,
      createdAt: new Date(),
    };
    this.mediaFolders.set(record.id, record);
    return clone(record);
  }

  async getMediaFolderById(tenantId: string, folderId: string): Promise<MediaFolderRecord | null> {
    const record = this.mediaFolders.get(folderId);
    if (!record || record.tenantId !== tenantId) return null;
    return clone(record);
  }

  async listMediaFolders(tenantId: string): Promise<MediaFolderRecord[]> {
    return Array.from(this.mediaFolders.values())
      .filter((record) => record.tenantId === tenantId)
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(clone);
  }

  async deleteMediaFolder(tenantId: string, folderId: string): Promise<boolean> {
    const record = this.mediaFolders.get(folderId);
    if (!record || record.tenantId !== tenantId) return false;
    this.mediaFolders.delete(folderId);
    for (const asset of this.mediaAssets.values()) {
      if (asset.tenantId === tenantId && asset.folderId === folderId) {
        asset.folderId = null;
      }
    }
    return true;
  }

  async createMediaAsset(
    tenantId: string,
    input: CreateMediaAssetInput,
  ): Promise<MediaAssetRecord> {
    this.assertUserReference("media_assets.uploaded_by", input.uploadedBy);
    for (const existing of this.mediaAssets.values()) {
      if (existing.tenantId === tenantId && existing.storageKey === input.storageKey) {
        throw new CoreConflictError(
          `Media asset with storage key "${input.storageKey}" already exists for this tenant`,
        );
      }
    }
    const now = new Date();
    const record: MediaAssetRecord = {
      id: input.id ?? randomUUID(),
      tenantId,
      folderId: input.folderId,
      storageKey: input.storageKey,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      width: null,
      height: null,
      altText: input.altText,
      focalPoint: null,
      tags: [...input.tags],
      status: input.status,
      uploadedBy: input.uploadedBy,
      createdAt: now,
      updatedAt: now,
    };
    this.mediaAssets.set(record.id, record);
    return clone(record);
  }

  async getMediaAssetById(tenantId: string, assetId: string): Promise<MediaAssetRecord | null> {
    const record = this.mediaAssets.get(assetId);
    if (!record || record.tenantId !== tenantId) return null;
    return clone(record);
  }

  async listMediaAssets(
    tenantId: string,
    filter?: ListMediaAssetsFilter,
  ): Promise<MediaAssetRecord[]> {
    let items = Array.from(this.mediaAssets.values()).filter(
      (record) => record.tenantId === tenantId,
    );
    if (filter?.folderId === null) {
      items = items.filter((record) => record.folderId === null);
    } else if (filter?.folderId !== undefined) {
      items = items.filter((record) => record.folderId === filter.folderId);
    }
    if (filter?.status !== undefined) {
      items = items.filter((record) => record.status === filter.status);
    }
    if (filter?.tag) {
      const targetTag = filter.tag.toLowerCase();
      items = items.filter((record) => record.tags.some((t) => t.toLowerCase() === targetTag));
    }
    if (filter?.search) {
      const q = filter.search.toLowerCase();
      items = items.filter(
        (record) =>
          record.filename.toLowerCase().includes(q) ||
          (record.altText?.toLowerCase().includes(q) ?? false),
      );
    }
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const start = filter?.offset ?? 0;
    const end = filter?.limit !== undefined ? start + filter.limit : undefined;
    return items.slice(start, end).map(clone);
  }

  async updateMediaAsset(
    tenantId: string,
    assetId: string,
    patch: UpdateMediaAssetInput,
  ): Promise<MediaAssetRecord | null> {
    const record = this.mediaAssets.get(assetId);
    if (!record || record.tenantId !== tenantId) return null;
    const updated: MediaAssetRecord = {
      ...record,
      folderId: patch.folderId !== undefined ? patch.folderId : record.folderId,
      width: patch.width !== undefined ? patch.width : record.width,
      height: patch.height !== undefined ? patch.height : record.height,
      altText: patch.altText !== undefined ? patch.altText : record.altText,
      focalPoint: patch.focalPoint !== undefined ? clone(patch.focalPoint) : record.focalPoint,
      tags: patch.tags !== undefined ? [...patch.tags] : record.tags,
      status: patch.status ?? record.status,
      updatedAt: new Date(),
    };
    this.mediaAssets.set(assetId, updated);
    return clone(updated);
  }

  async deleteMediaAsset(tenantId: string, assetId: string): Promise<boolean> {
    const record = this.mediaAssets.get(assetId);
    if (!record || record.tenantId !== tenantId) return false;
    return this.mediaAssets.delete(assetId);
  }

  async findMediaUsage(tenantId: string, assetId: string): Promise<MediaUsageReference[]> {
    const types = Array.from(this.contentTypes.values()).filter(
      (record) => record.tenantId === tenantId,
    );
    const tenantEntries = Array.from(this.entries.values()).filter(
      (record) => record.tenantId === tenantId,
    );
    return collectMediaUsageFromEntries(assetId, types, tenantEntries);
  }

  async getEntryByIdInTenant(
    tenantId: string,
    entryId: string,
  ): Promise<ContentEntryRecord | null> {
    const record = this.entries.get(entryId);
    if (!record || record.tenantId !== tenantId) return null;
    return clone(record);
  }

  async createApiKey(tenantId: string, input: CreateApiKeyInput): Promise<ApiKeyRecord> {
    for (const existing of this.apiKeys.values()) {
      if (existing.keyHash === input.keyHash) {
        throw new CoreConflictError("API key hash collision");
      }
    }
    const record: ApiKeyRecord = {
      id: randomUUID(),
      tenantId,
      name: input.name,
      keyPrefix: input.keyPrefix,
      keyHash: input.keyHash,
      scopes: [...input.scopes],
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      lastUsedAt: null,
      createdAt: new Date(),
    };
    this.apiKeys.set(record.id, record);
    return clone(record);
  }

  async listApiKeys(tenantId: string): Promise<ApiKeyRecord[]> {
    return Array.from(this.apiKeys.values())
      .filter((record) => record.tenantId === tenantId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(clone);
  }

  async getApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    for (const record of this.apiKeys.values()) {
      if (record.keyHash === keyHash) return clone(record);
    }
    return null;
  }

  async touchApiKeyLastUsed(apiKeyId: string, at: Date): Promise<void> {
    const record = this.apiKeys.get(apiKeyId);
    if (record) {
      record.lastUsedAt = new Date(at);
    }
  }

  async deleteApiKey(tenantId: string, apiKeyId: string): Promise<boolean> {
    const record = this.apiKeys.get(apiKeyId);
    if (!record || record.tenantId !== tenantId) return false;
    return this.apiKeys.delete(apiKeyId);
  }

  async upsertTenantMember(
    tenantId: string,
    userId: string,
    role: TenantRole,
  ): Promise<TenantMemberRecord> {
    this.assertUserReference("tenant_members.user_id", userId);
    const key = `${tenantId}:${userId}`;
    const existing = this.members.get(key);
    const record: TenantMemberRecord = {
      id: existing?.id ?? randomUUID(),
      tenantId,
      userId,
      role,
      createdAt: existing?.createdAt ?? new Date(),
    };
    this.members.set(key, record);
    return clone(record);
  }

  async getTenantMember(tenantId: string, userId: string): Promise<TenantMemberRecord | null> {
    const record = this.members.get(`${tenantId}:${userId}`);
    return record ? clone(record) : null;
  }

  async listTenantMembers(tenantId: string): Promise<TenantMemberRecord[]> {
    return Array.from(this.members.values())
      .filter((record) => record.tenantId === tenantId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(clone);
  }

  async deleteTenantMember(tenantId: string, userId: string): Promise<boolean> {
    return this.members.delete(`${tenantId}:${userId}`);
  }

  async createCustomRole(
    tenantId: string,
    input: { slug: string; name: string; permissions: string[] },
  ): Promise<CustomRoleRecord> {
    for (const existing of this.roles.values()) {
      if (existing.tenantId === tenantId && existing.slug === input.slug) {
        throw new CoreConflictError(`Custom role "${input.slug}" already exists for this tenant`);
      }
    }
    const record: CustomRoleRecord = {
      id: randomUUID(),
      tenantId,
      slug: input.slug,
      name: input.name,
      permissions: [...input.permissions],
      createdAt: new Date(),
    };
    this.roles.set(record.id, record);
    return clone(record);
  }

  async getCustomRoleBySlug(tenantId: string, slug: string): Promise<CustomRoleRecord | null> {
    for (const record of this.roles.values()) {
      if (record.tenantId === tenantId && record.slug === slug) {
        return clone(record);
      }
    }
    return null;
  }

  async listCustomRoles(tenantId: string): Promise<CustomRoleRecord[]> {
    return Array.from(this.roles.values())
      .filter((record) => record.tenantId === tenantId)
      .sort((a, b) => a.slug.localeCompare(b.slug))
      .map(clone);
  }

  async deleteCustomRole(tenantId: string, slug: string): Promise<boolean> {
    for (const [id, record] of this.roles.entries()) {
      if (record.tenantId === tenantId && record.slug === slug) {
        return this.roles.delete(id);
      }
    }
    return false;
  }

  async createAuditLog(tenantId: string, input: CreateAuditLogInput): Promise<AuditLogRecord> {
    const record: AuditLogRecord = {
      id: randomUUID(),
      tenantId,
      actorId: input.actorId,
      actorType: input.actorType,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      metadata: clone(input.metadata ?? {}),
      createdAt: new Date(),
    };
    this.logs.push(record);
    return clone(record);
  }

  async listAuditLogs(tenantId: string, filter?: ListAuditLogsFilter): Promise<AuditLogRecord[]> {
    let items = this.logs.filter((record) => record.tenantId === tenantId);
    if (filter?.action) items = items.filter((record) => record.action === filter.action);
    if (filter?.resourceType) {
      items = items.filter((record) => record.resourceType === filter.resourceType);
    }
    if (filter?.actorId) items = items.filter((record) => record.actorId === filter.actorId);
    items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const start = filter?.offset ?? 0;
    const end = filter?.limit !== undefined ? start + filter.limit : undefined;
    return items.slice(start, end).map(clone);
  }

  async getAuthSessionByToken(token: string): Promise<AuthSessionRecord | null> {
    const record = this.authSessions.get(token);
    return record ? clone(record) : null;
  }
}
