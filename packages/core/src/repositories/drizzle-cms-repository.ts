import { and, asc, desc, eq, isNotNull, isNull, lte, type SQL } from "drizzle-orm";
import type { CoreDatabase } from "../db/index.js";
import { session, user } from "../db/schema/auth.js";
import { contentEntries, contentEntryVersions, contentTypes } from "../db/schema/content.js";
import { auditLogs, customRoles } from "../db/schema/governance.js";
import { mediaAssets, mediaFolders } from "../db/schema/media.js";
import { tenantPlugins } from "../db/schema/plugins.js";
import { apiKeys, tenantMembers, tenants } from "../db/schema/tenancy.js";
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

function rethrowConflict(err: unknown, message: string): never {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") {
    throw new CoreConflictError(message);
  }
  throw err;
}

export class DrizzleCmsRepository implements CmsRepository {
  constructor(private readonly db: CoreDatabase) {}

  async createTenant(input: CreateTenantInput): Promise<TenantRecord> {
    try {
      const [row] = await this.db
        .insert(tenants)
        .values({
          slug: input.slug,
          name: input.name,
          defaultLocale: input.defaultLocale,
          locales: input.locales,
        })
        .returning();
      return row as TenantRecord;
    } catch (err) {
      rethrowConflict(err, `Tenant with slug "${input.slug}" already exists`);
    }
  }

  async getTenantById(id: string): Promise<TenantRecord | null> {
    const [row] = await this.db.select().from(tenants).where(eq(tenants.id, id)).limit(1);
    return (row as TenantRecord | undefined) ?? null;
  }

  async getTenantBySlug(slug: string): Promise<TenantRecord | null> {
    const [row] = await this.db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1);
    return (row as TenantRecord | undefined) ?? null;
  }

  async listTenants(): Promise<TenantRecord[]> {
    const rows = await this.db.select().from(tenants).orderBy(asc(tenants.createdAt));
    return rows as TenantRecord[];
  }

  async listTenantsForUser(userId: string): Promise<TenantRecord[]> {
    const rows = await this.db
      .select({
        id: tenants.id,
        slug: tenants.slug,
        name: tenants.name,
        defaultLocale: tenants.defaultLocale,
        locales: tenants.locales,
        createdAt: tenants.createdAt,
        updatedAt: tenants.updatedAt,
      })
      .from(tenants)
      .innerJoin(tenantMembers, eq(tenantMembers.tenantId, tenants.id))
      .where(eq(tenantMembers.userId, userId))
      .orderBy(asc(tenants.createdAt));
    return rows as TenantRecord[];
  }

  async createContentType(
    tenantId: string,
    input: CreateContentTypeInput,
  ): Promise<ContentTypeRecord> {
    try {
      const [row] = await this.db
        .insert(contentTypes)
        .values({
          tenantId,
          slug: input.slug,
          name: input.name,
          kind: input.kind,
          fields: input.fields,
        })
        .returning();
      return row as ContentTypeRecord;
    } catch (err) {
      rethrowConflict(
        err,
        `Content type with slug "${input.slug}" already exists for this tenant`,
      );
    }
  }

  async getContentTypeBySlug(tenantId: string, slug: string): Promise<ContentTypeRecord | null> {
    const [row] = await this.db
      .select()
      .from(contentTypes)
      .where(and(eq(contentTypes.tenantId, tenantId), eq(contentTypes.slug, slug)))
      .limit(1);
    return (row as ContentTypeRecord | undefined) ?? null;
  }

  async getContentTypeById(tenantId: string, id: string): Promise<ContentTypeRecord | null> {
    const [row] = await this.db
      .select()
      .from(contentTypes)
      .where(and(eq(contentTypes.tenantId, tenantId), eq(contentTypes.id, id)))
      .limit(1);
    return (row as ContentTypeRecord | undefined) ?? null;
  }

  async listContentTypes(tenantId: string): Promise<ContentTypeRecord[]> {
    const rows = await this.db
      .select()
      .from(contentTypes)
      .where(eq(contentTypes.tenantId, tenantId))
      .orderBy(asc(contentTypes.createdAt));
    return rows as ContentTypeRecord[];
  }

  async updateContentType(
    tenantId: string,
    slug: string,
    patch: UpdateContentTypeInput,
  ): Promise<ContentTypeRecord | null> {
    const updates: Partial<typeof contentTypes.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.kind !== undefined) updates.kind = patch.kind;
    if (patch.fields !== undefined) updates.fields = patch.fields;

    const [row] = await this.db
      .update(contentTypes)
      .set(updates)
      .where(and(eq(contentTypes.tenantId, tenantId), eq(contentTypes.slug, slug)))
      .returning();
    return (row as ContentTypeRecord | undefined) ?? null;
  }

  async deleteContentType(tenantId: string, slug: string): Promise<boolean> {
    const deleted = await this.db
      .delete(contentTypes)
      .where(and(eq(contentTypes.tenantId, tenantId), eq(contentTypes.slug, slug)))
      .returning({ id: contentTypes.id });
    return deleted.length > 0;
  }

  async createEntry(tenantId: string, input: CreateEntryInput): Promise<ContentEntryRecord> {
    try {
      const [row] = await this.db
        .insert(contentEntries)
        .values({
          tenantId,
          contentTypeId: input.contentTypeId,
          ...(input.translationGroupId ? { translationGroupId: input.translationGroupId } : {}),
          locale: input.locale,
          status: input.status,
          scheduledAt: input.scheduledAt,
          data: input.data,
          publishedAt: input.publishedAt,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return row as ContentEntryRecord;
    } catch (err) {
      rethrowConflict(
        err,
        `An entry for translation group "${input.translationGroupId ?? "new"}" already exists for locale "${input.locale}"`,
      );
    }
  }

  async getEntryById(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
  ): Promise<ContentEntryRecord | null> {
    const [row] = await this.db
      .select()
      .from(contentEntries)
      .where(
        and(
          eq(contentEntries.tenantId, tenantId),
          eq(contentEntries.contentTypeId, contentTypeId),
          eq(contentEntries.id, entryId),
        ),
      )
      .limit(1);
    return (row as ContentEntryRecord | undefined) ?? null;
  }

  async listEntries(
    tenantId: string,
    contentTypeId: string,
    filter?: ListEntriesFilter,
  ): Promise<ContentEntryRecord[]> {
    const conditions: SQL[] = [
      eq(contentEntries.tenantId, tenantId),
      eq(contentEntries.contentTypeId, contentTypeId),
    ];
    if (filter?.status !== undefined) {
      conditions.push(eq(contentEntries.status, filter.status));
    }
    if (filter?.locale !== undefined) {
      conditions.push(eq(contentEntries.locale, filter.locale));
    }

    const baseQuery = this.db
      .select()
      .from(contentEntries)
      .where(and(...conditions))
      .orderBy(desc(contentEntries.createdAt));

    const rows =
      filter?.limit !== undefined
        ? await baseQuery.limit(filter.limit).offset(filter.offset ?? 0)
        : filter?.offset !== undefined
          ? await baseQuery.offset(filter.offset)
          : await baseQuery;

    return rows as ContentEntryRecord[];
  }

  async listEntriesByTranslationGroup(
    tenantId: string,
    contentTypeId: string,
    translationGroupId: string,
  ): Promise<ContentEntryRecord[]> {
    const rows = await this.db
      .select()
      .from(contentEntries)
      .where(
        and(
          eq(contentEntries.tenantId, tenantId),
          eq(contentEntries.contentTypeId, contentTypeId),
          eq(contentEntries.translationGroupId, translationGroupId),
        ),
      )
      .orderBy(asc(contentEntries.locale));
    return rows as ContentEntryRecord[];
  }

  async listDueScheduledEntries(now: Date): Promise<ContentEntryRecord[]> {
    const rows = await this.db
      .select()
      .from(contentEntries)
      .where(
        and(
          eq(contentEntries.status, "scheduled"),
          isNotNull(contentEntries.scheduledAt),
          lte(contentEntries.scheduledAt, now),
        ),
      );
    return rows as ContentEntryRecord[];
  }

  async updateEntry(
    tenantId: string,
    contentTypeId: string,
    entryId: string,
    patch: UpdateEntryInput,
  ): Promise<ContentEntryRecord | null> {
    const updates: Partial<typeof contentEntries.$inferInsert> = {
      version: patch.version,
      updatedAt: new Date(),
    };
    if (patch.locale !== undefined) updates.locale = patch.locale;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.scheduledAt !== undefined) updates.scheduledAt = patch.scheduledAt;
    if (patch.data !== undefined) updates.data = patch.data;
    if (patch.publishedAt !== undefined) updates.publishedAt = patch.publishedAt;
    if (patch.updatedBy !== undefined) updates.updatedBy = patch.updatedBy;

    const [row] = await this.db
      .update(contentEntries)
      .set(updates)
      .where(
        and(
          eq(contentEntries.tenantId, tenantId),
          eq(contentEntries.contentTypeId, contentTypeId),
          eq(contentEntries.id, entryId),
        ),
      )
      .returning();
    return (row as ContentEntryRecord | undefined) ?? null;
  }

  async deleteEntry(tenantId: string, contentTypeId: string, entryId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(contentEntries)
      .where(
        and(
          eq(contentEntries.tenantId, tenantId),
          eq(contentEntries.contentTypeId, contentTypeId),
          eq(contentEntries.id, entryId),
        ),
      )
      .returning({ id: contentEntries.id });
    return deleted.length > 0;
  }

  async createEntryVersion(
    tenantId: string,
    input: CreateEntryVersionInput,
  ): Promise<ContentEntryVersionRecord> {
    try {
      const [row] = await this.db
        .insert(contentEntryVersions)
        .values({
          tenantId,
          entryId: input.entryId,
          version: input.version,
          status: input.status,
          locale: input.locale,
          data: input.data,
          note: input.note ?? null,
          createdBy: input.createdBy,
        })
        .returning();
      return row as ContentEntryVersionRecord;
    } catch (err) {
      rethrowConflict(
        err,
        `Version ${input.version} already exists for entry "${input.entryId}"`,
      );
    }
  }

  async listEntryVersions(
    tenantId: string,
    entryId: string,
  ): Promise<ContentEntryVersionRecord[]> {
    const rows = await this.db
      .select()
      .from(contentEntryVersions)
      .where(
        and(
          eq(contentEntryVersions.tenantId, tenantId),
          eq(contentEntryVersions.entryId, entryId),
        ),
      )
      .orderBy(desc(contentEntryVersions.version));
    return rows as ContentEntryVersionRecord[];
  }

  async getEntryVersion(
    tenantId: string,
    entryId: string,
    version: number,
  ): Promise<ContentEntryVersionRecord | null> {
    const [row] = await this.db
      .select()
      .from(contentEntryVersions)
      .where(
        and(
          eq(contentEntryVersions.tenantId, tenantId),
          eq(contentEntryVersions.entryId, entryId),
          eq(contentEntryVersions.version, version),
        ),
      )
      .limit(1);
    return (row as ContentEntryVersionRecord | undefined) ?? null;
  }

  async listTenantPlugins(tenantId: string): Promise<TenantPluginRecord[]> {
    const rows = await this.db
      .select()
      .from(tenantPlugins)
      .where(eq(tenantPlugins.tenantId, tenantId));
    return rows as TenantPluginRecord[];
  }

  async upsertTenantPlugin(
    tenantId: string,
    pluginId: string,
    enabled: boolean,
    settings: Record<string, unknown>,
  ): Promise<TenantPluginRecord> {
    const [row] = await this.db
      .insert(tenantPlugins)
      .values({
        tenantId,
        pluginId,
        enabled,
        settings,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [tenantPlugins.tenantId, tenantPlugins.pluginId],
        set: {
          enabled,
          settings,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row as TenantPluginRecord;
  }

  async createMediaFolder(
    tenantId: string,
    input: CreateMediaFolderInput,
  ): Promise<MediaFolderRecord> {
    try {
      const [row] = await this.db
        .insert(mediaFolders)
        .values({
          tenantId,
          parentId: input.parentId,
          name: input.name,
          path: input.path,
        })
        .returning();
      return row as MediaFolderRecord;
    } catch (err) {
      rethrowConflict(err, `Media folder path "${input.path}" already exists for this tenant`);
    }
  }

  async getMediaFolderById(tenantId: string, folderId: string): Promise<MediaFolderRecord | null> {
    const [row] = await this.db
      .select()
      .from(mediaFolders)
      .where(and(eq(mediaFolders.tenantId, tenantId), eq(mediaFolders.id, folderId)))
      .limit(1);
    return (row as MediaFolderRecord | undefined) ?? null;
  }

  async listMediaFolders(tenantId: string): Promise<MediaFolderRecord[]> {
    const rows = await this.db
      .select()
      .from(mediaFolders)
      .where(eq(mediaFolders.tenantId, tenantId))
      .orderBy(asc(mediaFolders.path));
    return rows as MediaFolderRecord[];
  }

  async deleteMediaFolder(tenantId: string, folderId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(mediaFolders)
      .where(and(eq(mediaFolders.tenantId, tenantId), eq(mediaFolders.id, folderId)))
      .returning({ id: mediaFolders.id });
    return deleted.length > 0;
  }

  async createMediaAsset(
    tenantId: string,
    input: CreateMediaAssetInput,
  ): Promise<MediaAssetRecord> {
    try {
      const [row] = await this.db
        .insert(mediaAssets)
        .values({
          ...(input.id ? { id: input.id } : {}),
          tenantId,
          folderId: input.folderId,
          storageKey: input.storageKey,
          filename: input.filename,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          altText: input.altText,
          tags: input.tags,
          status: input.status,
          uploadedBy: input.uploadedBy,
        })
        .returning();
      return row as MediaAssetRecord;
    } catch (err) {
      rethrowConflict(
        err,
        `Media asset with storage key "${input.storageKey}" already exists for this tenant`,
      );
    }
  }

  async getMediaAssetById(tenantId: string, assetId: string): Promise<MediaAssetRecord | null> {
    const [row] = await this.db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.tenantId, tenantId), eq(mediaAssets.id, assetId)))
      .limit(1);
    return (row as MediaAssetRecord | undefined) ?? null;
  }

  async listMediaAssets(
    tenantId: string,
    filter?: ListMediaAssetsFilter,
  ): Promise<MediaAssetRecord[]> {
    const conditions: SQL[] = [eq(mediaAssets.tenantId, tenantId)];
    if (filter?.folderId === null) {
      conditions.push(isNull(mediaAssets.folderId));
    } else if (filter?.folderId !== undefined) {
      conditions.push(eq(mediaAssets.folderId, filter.folderId));
    }
    if (filter?.status !== undefined) {
      conditions.push(eq(mediaAssets.status, filter.status));
    }

    let rows = (await this.db
      .select()
      .from(mediaAssets)
      .where(and(...conditions))
      .orderBy(desc(mediaAssets.createdAt))) as MediaAssetRecord[];

    if (filter?.tag) {
      const targetTag = filter.tag.toLowerCase();
      rows = rows.filter((row) => row.tags.some((t) => t.toLowerCase() === targetTag));
    }
    if (filter?.search) {
      const q = filter.search.toLowerCase();
      rows = rows.filter(
        (row) =>
          row.filename.toLowerCase().includes(q) ||
          (row.altText?.toLowerCase().includes(q) ?? false),
      );
    }

    const start = filter?.offset ?? 0;
    const end = filter?.limit !== undefined ? start + filter.limit : undefined;
    return rows.slice(start, end);
  }

  async updateMediaAsset(
    tenantId: string,
    assetId: string,
    patch: UpdateMediaAssetInput,
  ): Promise<MediaAssetRecord | null> {
    const updates: Partial<typeof mediaAssets.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (patch.folderId !== undefined) updates.folderId = patch.folderId;
    if (patch.width !== undefined) updates.width = patch.width;
    if (patch.height !== undefined) updates.height = patch.height;
    if (patch.altText !== undefined) updates.altText = patch.altText;
    if (patch.focalPoint !== undefined) updates.focalPoint = patch.focalPoint;
    if (patch.tags !== undefined) updates.tags = patch.tags;
    if (patch.status !== undefined) updates.status = patch.status;

    const [row] = await this.db
      .update(mediaAssets)
      .set(updates)
      .where(and(eq(mediaAssets.tenantId, tenantId), eq(mediaAssets.id, assetId)))
      .returning();
    return (row as MediaAssetRecord | undefined) ?? null;
  }

  async deleteMediaAsset(tenantId: string, assetId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(mediaAssets)
      .where(and(eq(mediaAssets.tenantId, tenantId), eq(mediaAssets.id, assetId)))
      .returning({ id: mediaAssets.id });
    return deleted.length > 0;
  }

  async findMediaUsage(tenantId: string, assetId: string): Promise<MediaUsageReference[]> {
    const [types, entries] = await Promise.all([
      this.listContentTypes(tenantId),
      this.db.select().from(contentEntries).where(eq(contentEntries.tenantId, tenantId)),
    ]);
    return collectMediaUsageFromEntries(assetId, types, entries as ContentEntryRecord[]);
  }

  async getEntryByIdInTenant(
    tenantId: string,
    entryId: string,
  ): Promise<ContentEntryRecord | null> {
    const [row] = await this.db
      .select()
      .from(contentEntries)
      .where(and(eq(contentEntries.tenantId, tenantId), eq(contentEntries.id, entryId)))
      .limit(1);
    return (row as ContentEntryRecord | undefined) ?? null;
  }

  async createApiKey(tenantId: string, input: CreateApiKeyInput): Promise<ApiKeyRecord> {
    try {
      const [row] = await this.db
        .insert(apiKeys)
        .values({
          tenantId,
          name: input.name,
          keyPrefix: input.keyPrefix,
          keyHash: input.keyHash,
          scopes: input.scopes,
          expiresAt: input.expiresAt,
        })
        .returning();
      return row as ApiKeyRecord;
    } catch (err) {
      rethrowConflict(err, "API key hash collision");
    }
  }

  async listApiKeys(tenantId: string): Promise<ApiKeyRecord[]> {
    const rows = await this.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.tenantId, tenantId))
      .orderBy(desc(apiKeys.createdAt));
    return rows as ApiKeyRecord[];
  }

  async getApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | null> {
    const [row] = await this.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, keyHash))
      .limit(1);
    return (row as ApiKeyRecord | undefined) ?? null;
  }

  async touchApiKeyLastUsed(apiKeyId: string, at: Date): Promise<void> {
    await this.db.update(apiKeys).set({ lastUsedAt: at }).where(eq(apiKeys.id, apiKeyId));
  }

  async deleteApiKey(tenantId: string, apiKeyId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(apiKeys)
      .where(and(eq(apiKeys.tenantId, tenantId), eq(apiKeys.id, apiKeyId)))
      .returning({ id: apiKeys.id });
    return deleted.length > 0;
  }

  async userExists(userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return row !== undefined;
  }

  async upsertTenantMember(
    tenantId: string,
    userId: string,
    role: TenantRole,
  ): Promise<TenantMemberRecord> {
    const [row] = await this.db
      .insert(tenantMembers)
      .values({ tenantId, userId, role })
      .onConflictDoUpdate({
        target: [tenantMembers.tenantId, tenantMembers.userId],
        set: { role },
      })
      .returning();
    return row as TenantMemberRecord;
  }

  async getTenantMember(tenantId: string, userId: string): Promise<TenantMemberRecord | null> {
    const [row] = await this.db
      .select()
      .from(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
      .limit(1);
    return (row as TenantMemberRecord | undefined) ?? null;
  }

  async listTenantMembers(tenantId: string): Promise<TenantMemberRecord[]> {
    const rows = await this.db
      .select()
      .from(tenantMembers)
      .where(eq(tenantMembers.tenantId, tenantId))
      .orderBy(asc(tenantMembers.createdAt));
    return rows as TenantMemberRecord[];
  }

  async deleteTenantMember(tenantId: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(tenantMembers)
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.userId, userId)))
      .returning({ id: tenantMembers.id });
    return deleted.length > 0;
  }

  async createCustomRole(
    tenantId: string,
    input: { slug: string; name: string; permissions: string[] },
  ): Promise<CustomRoleRecord> {
    try {
      const [row] = await this.db
        .insert(customRoles)
        .values({
          tenantId,
          slug: input.slug,
          name: input.name,
          permissions: input.permissions,
        })
        .returning();
      return row as CustomRoleRecord;
    } catch (err) {
      rethrowConflict(err, `Custom role "${input.slug}" already exists for this tenant`);
    }
  }

  async getCustomRoleBySlug(tenantId: string, slug: string): Promise<CustomRoleRecord | null> {
    const [row] = await this.db
      .select()
      .from(customRoles)
      .where(and(eq(customRoles.tenantId, tenantId), eq(customRoles.slug, slug)))
      .limit(1);
    return (row as CustomRoleRecord | undefined) ?? null;
  }

  async listCustomRoles(tenantId: string): Promise<CustomRoleRecord[]> {
    const rows = await this.db
      .select()
      .from(customRoles)
      .where(eq(customRoles.tenantId, tenantId))
      .orderBy(asc(customRoles.slug));
    return rows as CustomRoleRecord[];
  }

  async deleteCustomRole(tenantId: string, slug: string): Promise<boolean> {
    const deleted = await this.db
      .delete(customRoles)
      .where(and(eq(customRoles.tenantId, tenantId), eq(customRoles.slug, slug)))
      .returning({ id: customRoles.id });
    return deleted.length > 0;
  }

  async createAuditLog(tenantId: string, input: CreateAuditLogInput): Promise<AuditLogRecord> {
    const [row] = await this.db
      .insert(auditLogs)
      .values({
        tenantId,
        actorId: input.actorId,
        actorType: input.actorType,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        metadata: input.metadata ?? {},
      })
      .returning();
    return row as AuditLogRecord;
  }

  async listAuditLogs(tenantId: string, filter?: ListAuditLogsFilter): Promise<AuditLogRecord[]> {
    const conditions: SQL[] = [eq(auditLogs.tenantId, tenantId)];
    if (filter?.action) conditions.push(eq(auditLogs.action, filter.action));
    if (filter?.resourceType) conditions.push(eq(auditLogs.resourceType, filter.resourceType));
    if (filter?.actorId) conditions.push(eq(auditLogs.actorId, filter.actorId));

    const baseQuery = this.db
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt));

    const rows =
      filter?.limit !== undefined
        ? await baseQuery.limit(filter.limit).offset(filter.offset ?? 0)
        : filter?.offset !== undefined
          ? await baseQuery.offset(filter.offset)
          : await baseQuery;

    return rows as AuditLogRecord[];
  }

  async getAuthSessionByToken(token: string): Promise<AuthSessionRecord | null> {
    const [row] = await this.db
      .select({
        sessionId: session.id,
        token: session.token,
        userId: session.userId,
        email: user.email,
        name: user.name,
        expiresAt: session.expiresAt,
      })
      .from(session)
      .innerJoin(user, eq(session.userId, user.id))
      .where(eq(session.token, token))
      .limit(1);
    return (row as AuthSessionRecord | undefined) ?? null;
  }
}
