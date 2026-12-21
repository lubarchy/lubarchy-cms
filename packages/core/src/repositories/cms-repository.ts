import type { FieldSchemaConfig } from "../db/schema/content.js";
import type { MediaFocalPoint } from "../db/schema/media.js";
import type { TenantRole } from "../rbac/rbac.js";

export type MediaAssetStatus = "pending" | "ready";
export type AuditActorType = "user" | "api_key" | "system";

export type ContentTypeKind = "collection" | "singleton";

export type ContentStatus = "draft" | "in_review" | "published" | "scheduled" | "archived";

export interface TenantRecord {
  id: string;
  slug: string;
  name: string;
  defaultLocale: string;
  locales: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ContentTypeRecord {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  kind: ContentTypeKind;
  fields: FieldSchemaConfig[];
  createdAt: Date;
  updatedAt: Date;
}

export interface ContentEntryRecord {
  id: string;
  tenantId: string;
  contentTypeId: string;
  translationGroupId: string;
  locale: string;
  status: ContentStatus;
  scheduledAt: Date | null;
  data: Record<string, unknown>;
  version: number;
  publishedAt: Date | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContentEntryVersionRecord {
  id: string;
  tenantId: string;
  entryId: string;
  version: number;
  status: ContentStatus;
  locale: string;
  data: Record<string, unknown>;
  note: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export interface TenantPluginRecord {
  id: string;
  tenantId: string;
  pluginId: string;
  enabled: boolean;
  settings: Record<string, unknown>;
  updatedAt: Date;
}

export interface MediaFolderRecord {
  id: string;
  tenantId: string;
  parentId: string | null;
  name: string;
  path: string;
  createdAt: Date;
}

export interface MediaAssetRecord {
  id: string;
  tenantId: string;
  folderId: string | null;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  focalPoint: MediaFocalPoint | null;
  tags: string[];
  status: MediaAssetStatus;
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMediaFolderInput {
  parentId: string | null;
  name: string;
  path: string;
}

export interface CreateMediaAssetInput {
  id?: string;
  folderId: string | null;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  altText: string | null;
  tags: string[];
  status: MediaAssetStatus;
  uploadedBy: string | null;
}

export interface UpdateMediaAssetInput {
  folderId?: string | null;
  width?: number | null;
  height?: number | null;
  altText?: string | null;
  focalPoint?: MediaFocalPoint | null;
  tags?: string[];
  status?: MediaAssetStatus;
}

export interface ListMediaAssetsFilter {
  folderId?: string | null;
  tag?: string;
  status?: MediaAssetStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface MediaUsageReference {
  entryId: string;
  contentTypeId: string;
  contentTypeSlug: string;
  locale: string;
  status: ContentStatus;
  fieldKey: string;
}

export interface ApiKeyRecord {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface CreateApiKeyInput {
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  expiresAt: Date | null;
}

export interface TenantMemberRecord {
  id: string;
  tenantId: string;
  userId: string;
  role: TenantRole;
  createdAt: Date;
}

export interface CustomRoleRecord {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  permissions: string[];
  createdAt: Date;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  actorId: string | null;
  actorType: AuditActorType;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface CreateAuditLogInput {
  actorId: string | null;
  actorType: AuditActorType;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Record<string, unknown>;
}

export interface ListAuditLogsFilter {
  action?: string;
  resourceType?: string;
  actorId?: string;
  limit?: number;
  offset?: number;
}

export interface AuthSessionRecord {
  sessionId: string;
  token: string;
  userId: string;
  email: string;
  name: string;
  expiresAt: Date;
}

export interface CreateTenantInput {
  slug: string;
  name: string;
  defaultLocale: string;
  locales: string[];
}

export interface CreateContentTypeInput {
  slug: string;
  name: string;
  kind: ContentTypeKind;
  fields: FieldSchemaConfig[];
}

export interface UpdateContentTypeInput {
  name?: string;
  kind?: ContentTypeKind;
  fields?: FieldSchemaConfig[];
}

export interface CreateEntryInput {
  contentTypeId: string;
  translationGroupId?: string;
  locale: string;
  status: ContentStatus;
  scheduledAt: Date | null;
  data: Record<string, unknown>;
  publishedAt: Date | null;
  createdBy: string | null;
}

export interface UpdateEntryInput {
  locale?: string;
  status?: ContentStatus;
  scheduledAt?: Date | null;
  data?: Record<string, unknown>;
  version: number;
  publishedAt?: Date | null;
  updatedBy?: string | null;
}

export interface CreateEntryVersionInput {
  entryId: string;
  version: number;
  status: ContentStatus;
  locale: string;
  data: Record<string, unknown>;
  note?: string | null;
  createdBy: string | null;
}

export interface ListEntriesFilter {
  status?: ContentStatus;
  locale?: string;
  limit?: number;
  offset?: number;
}

export interface CmsRepository {
  createTenant(input: CreateTenantInput): Promise<TenantRecord>;
  getTenantById(id: string): Promise<TenantRecord | null>;
  getTenantBySlug(slug: string): Promise<TenantRecord | null>;
  listTenants(): Promise<TenantRecord[]>;
  listTenantsForUser(userId: string): Promise<TenantRecord[]>;

  createContentType(tenantId: string, input: CreateContentTypeInput): Promise<ContentTypeRecord>;
  getContentTypeBySlug(tenantId: string, slug: string): Promise<ContentTypeRecord | null>;
  getContentTypeById(tenantId: string, id: string): Promise<ContentTypeRecord | null>;
  listContentTypes(tenantId: string): Promise<ContentTypeRecord[]>;
  updateContentType(
    tenantId: string,
    slug: string,
    patch: UpdateContentTypeInput,
  ): Promise<ContentTypeRecord | null>;
  deleteContentType(tenantId: string, slug: string): Promise<boolean>;

  createEntry(tenantId: string, input: CreateEntryInput): Promise<ContentEntryRecord>;
  getEntryById(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
  ): Promise<ContentEntryRecord | null>;
  listEntries(
    tenantId: string,
    contentTypeId: string,
    filter?: ListEntriesFilter,
  ): Promise<ContentEntryRecord[]>;
  listEntriesByTranslationGroup(
    tenantId: string,
    contentTypeId: string,
    translationGroupId: string,
  ): Promise<ContentEntryRecord[]>;
  listDueScheduledEntries(now: Date): Promise<ContentEntryRecord[]>;
  updateEntry(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
    patch: UpdateEntryInput,
  ): Promise<ContentEntryRecord | null>;
  deleteEntry(tenantId: string, contentTypeId: string, entryId: string): Promise<boolean>;

  createEntryVersion(
    tenantId: string,
    input: CreateEntryVersionInput,
  ): Promise<ContentEntryVersionRecord>;
  listEntryVersions(tenantId: string, entryId: string): Promise<ContentEntryVersionRecord[]>;
  getEntryVersion(
    tenantId: string,
    entryId: string,
    version: number,
  ): Promise<ContentEntryVersionRecord | null>;

  listTenantPlugins(tenantId: string): Promise<TenantPluginRecord[]>;
  upsertTenantPlugin(
    tenantId: string,
    pluginId: string,
    enabled: boolean,
    settings: Record<string, unknown>,
  ): Promise<TenantPluginRecord>;

  createMediaFolder(tenantId: string, input: CreateMediaFolderInput): Promise<MediaFolderRecord>;
  getMediaFolderById(tenantId: string, folderId: string): Promise<MediaFolderRecord | null>;
  listMediaFolders(tenantId: string): Promise<MediaFolderRecord[]>;
  deleteMediaFolder(tenantId: string, folderId: string): Promise<boolean>;

  createMediaAsset(tenantId: string, input: CreateMediaAssetInput): Promise<MediaAssetRecord>;
  getMediaAssetById(tenantId: string, assetId: string): Promise<MediaAssetRecord | null>;
  listMediaAssets(tenantId: string, filter?: ListMediaAssetsFilter): Promise<MediaAssetRecord[]>;
  updateMediaAsset(
    tenantId: string,
    assetId: string,
    patch: UpdateMediaAssetInput,
  ): Promise<MediaAssetRecord | null>;
  deleteMediaAsset(tenantId: string, assetId: string): Promise<boolean>;
  findMediaUsage(tenantId: string, assetId: string): Promise<MediaUsageReference[]>;

  getEntryByIdInTenant(tenantId: string, entryId: string): Promise<ContentEntryRecord | null>;

  createApiKey(tenantId: string, input: CreateApiKeyInput): Promise<ApiKeyRecord>;
  listApiKeys(tenantId: string): Promise<ApiKeyRecord[]>;
  getApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null>;
  touchApiKeyLastUsed(apiKeyId: string, at: Date): Promise<void>;
  deleteApiKey(tenantId: string, apiKeyId: string): Promise<boolean>;

  /** True when a Better Auth user row with this id exists. */
  userExists(userId: string): Promise<boolean>;

  upsertTenantMember(
    tenantId: string,
    userId: string,
    role: TenantRole,
  ): Promise<TenantMemberRecord>;
  getTenantMember(tenantId: string, userId: string): Promise<TenantMemberRecord | null>;
  listTenantMembers(tenantId: string): Promise<TenantMemberRecord[]>;
  deleteTenantMember(tenantId: string, userId: string): Promise<boolean>;

  createCustomRole(
    tenantId: string,
    input: { slug: string; name: string; permissions: string[] },
  ): Promise<CustomRoleRecord>;
  getCustomRoleBySlug(tenantId: string, slug: string): Promise<CustomRoleRecord | null>;
  listCustomRoles(tenantId: string): Promise<CustomRoleRecord[]>;
  deleteCustomRole(tenantId: string, slug: string): Promise<boolean>;

  createAuditLog(tenantId: string, input: CreateAuditLogInput): Promise<AuditLogRecord>;
  listAuditLogs(tenantId: string, filter?: ListAuditLogsFilter): Promise<AuditLogRecord[]>;

  getAuthSessionByToken(token: string): Promise<AuthSessionRecord | null>;
}
