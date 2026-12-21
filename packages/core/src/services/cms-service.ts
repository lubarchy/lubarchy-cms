import { z } from "zod";
import type { FieldSchemaConfig } from "../db/schema/content.js";
import { CoreConflictError, CoreNotFoundError, CoreValidationError } from "../errors.js";
import type { PluginHost } from "../plugins/host.js";
import { signPreviewToken, verifyPreviewToken } from "../preview/preview-token.js";
import type {
  AuditActorType,
  CmsRepository,
  ContentEntryRecord,
  ContentEntryVersionRecord,
  ContentStatus,
  ContentTypeKind,
  ContentTypeRecord,
  ListEntriesFilter,
  TenantPluginRecord,
  TenantRecord,
} from "../repositories/cms-repository.js";
import { compileEntryDataSchema, validateContentTypeFields } from "../schema-engine/compiler.js";
import { diffEntryData, type FieldDiffEntry } from "../versioning/diff.js";
import { assertValidWorkflowTransition } from "../workflow/state-machine.js";
import { attributedUserId } from "./attribution.js";

const SlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must contain lowercase letters, numbers, and hyphens");

const ContentStatusSchema = z.enum([
  "draft",
  "in_review",
  "published",
  "scheduled",
  "archived",
]);

const ContentTypeKindSchema = z.enum(["collection", "singleton"]);

const CreateTenantSchema = z.object({
  slug: SlugSchema,
  name: z.string().min(1, "Tenant name is required").max(120),
  defaultLocale: z.string().min(2).max(16).optional(),
  locales: z.array(z.string().min(2).max(16)).optional(),
});

const CreateContentTypeSchema = z.object({
  slug: SlugSchema,
  name: z.string().min(1, "Content type name is required").max(120),
  kind: ContentTypeKindSchema.optional(),
  fields: z.array(z.unknown()),
});

const UpdateContentTypeSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  kind: ContentTypeKindSchema.optional(),
  fields: z.array(z.unknown()).optional(),
});

export interface TenantPluginView {
  pluginId: string;
  name: string;
  version: string;
  description: string | null;
  enabled: boolean;
  settings: Record<string, unknown>;
  updatedAt: Date | null;
}

export type ResolvedContentEntryRecord = ContentEntryRecord & {
  resolvedLocale?: string;
  isFallback?: boolean;
};

function parseOptionalDate(value: string | Date | null | undefined): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new CoreValidationError("Invalid scheduledAt timestamp");
    }
    return value;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new CoreValidationError(`Invalid scheduledAt timestamp "${value}"`);
  }
  return parsed;
}

export class CmsService {
  constructor(
    private readonly repo: CmsRepository,
    private readonly pluginHost: PluginHost,
  ) {}

  async createTenant(input: {
    slug: string;
    name: string;
    defaultLocale?: string;
    locales?: string[];
  }): Promise<TenantRecord> {
    const parsed = CreateTenantSchema.safeParse(input);
    if (!parsed.success) {
      throw new CoreValidationError("Invalid tenant payload", parsed.error.flatten());
    }

    const defaultLocale = parsed.data.defaultLocale ?? "ar";
    const localesSet = new Set(parsed.data.locales ?? [defaultLocale, "en"]);
    localesSet.add(defaultLocale);

    return this.repo.createTenant({
      slug: parsed.data.slug,
      name: parsed.data.name,
      defaultLocale,
      locales: Array.from(localesSet),
    });
  }

  async listTenants(): Promise<TenantRecord[]> {
    return this.repo.listTenants();
  }

  async listTenantsForUser(userId: string): Promise<TenantRecord[]> {
    return this.repo.listTenantsForUser(userId);
  }

  async getTenantBySlug(slug: string): Promise<TenantRecord> {
    const tenant = await this.repo.getTenantBySlug(slug);
    if (!tenant) {
      throw new CoreNotFoundError(`Tenant "${slug}" not found`);
    }
    return tenant;
  }

  private async requireTenantById(tenantId: string): Promise<TenantRecord> {
    const tenant = await this.repo.getTenantById(tenantId);
    if (!tenant) {
      throw new CoreNotFoundError(`Tenant "${tenantId}" not found`);
    }
    return tenant;
  }

  async createContentType(
    tenantId: string,
    input: {
      slug: string;
      name: string;
      kind?: ContentTypeKind;
      fields: FieldSchemaConfig[];
    },
  ): Promise<ContentTypeRecord> {
    const parsed = CreateContentTypeSchema.safeParse(input);
    if (!parsed.success) {
      throw new CoreValidationError("Invalid content type payload", parsed.error.flatten());
    }

    const fields = parsed.data.fields as FieldSchemaConfig[];
    validateContentTypeFields(fields, this.pluginHost);

    return this.repo.createContentType(tenantId, {
      slug: parsed.data.slug,
      name: parsed.data.name,
      kind: parsed.data.kind ?? "collection",
      fields,
    });
  }

  async listContentTypes(tenantId: string): Promise<ContentTypeRecord[]> {
    return this.repo.listContentTypes(tenantId);
  }

  async getContentType(tenantId: string, slug: string): Promise<ContentTypeRecord> {
    const contentType = await this.repo.getContentTypeBySlug(tenantId, slug);
    if (!contentType) {
      throw new CoreNotFoundError(`Content type "${slug}" not found`);
    }
    return contentType;
  }

  async updateContentType(
    tenantId: string,
    slug: string,
    patch: {
      name?: string;
      kind?: ContentTypeKind;
      fields?: FieldSchemaConfig[];
    },
  ): Promise<ContentTypeRecord> {
    const parsed = UpdateContentTypeSchema.safeParse(patch);
    if (!parsed.success) {
      throw new CoreValidationError("Invalid content type update payload", parsed.error.flatten());
    }

    await this.getContentType(tenantId, slug);

    const fields = parsed.data.fields as FieldSchemaConfig[] | undefined;
    if (fields !== undefined) {
      validateContentTypeFields(fields, this.pluginHost);
    }

    const updated = await this.repo.updateContentType(tenantId, slug, {
      name: parsed.data.name,
      kind: parsed.data.kind,
      fields,
    });
    if (!updated) {
      throw new CoreNotFoundError(`Content type "${slug}" not found`);
    }
    return updated;
  }

  async deleteContentType(tenantId: string, slug: string): Promise<void> {
    const deleted = await this.repo.deleteContentType(tenantId, slug);
    if (!deleted) {
      throw new CoreNotFoundError(`Content type "${slug}" not found`);
    }
  }

  private async getEnabledPluginIds(tenantId: string): Promise<Set<string>> {
    const rows = await this.repo.listTenantPlugins(tenantId);
    const disabled = new Set(rows.filter((row) => !row.enabled).map((row) => row.pluginId));
    const enabled = new Set<string>();
    for (const plugin of this.pluginHost.listPlugins()) {
      if (!disabled.has(plugin.id)) {
        enabled.add(plugin.id);
      }
    }
    return enabled;
  }

  private validateStatus(status: unknown): ContentStatus {
    const parsed = ContentStatusSchema.safeParse(status);
    if (!parsed.success) {
      throw new CoreValidationError(`Invalid content status "${String(status)}"`);
    }
    return parsed.data;
  }

  async createEntry(
    tenantId: string,
    contentTypeSlug: string,
    input: {
      translationGroupId?: string;
      locale?: string;
      status?: ContentStatus;
      scheduledAt?: string | Date | null;
      note?: string;
      data: Record<string, unknown>;
      actorId?: string | null;
      actorType?: AuditActorType;
    },
  ): Promise<ContentEntryRecord> {
    const tenant = await this.requireTenantById(tenantId);
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const locale = input.locale ?? tenant.defaultLocale;

    if (!tenant.locales.includes(locale)) {
      throw new CoreValidationError(
        `Locale "${locale}" is not enabled for tenant "${tenant.slug}"`,
      );
    }

    const status = input.status !== undefined ? this.validateStatus(input.status) : "draft";
    const scheduledAt = status === "scheduled" ? parseOptionalDate(input.scheduledAt) : null;
    assertValidWorkflowTransition(null, status, scheduledAt);

    if (!input.data || typeof input.data !== "object" || Array.isArray(input.data)) {
      throw new CoreValidationError("Entry data must be a plain object");
    }

    if (contentType.kind === "singleton") {
      const existing = await this.repo.listEntries(tenantId, contentType.id, {
        locale,
        limit: 1,
      });
      if (existing.length > 0) {
        throw new CoreConflictError(
          `Singleton content type "${contentTypeSlug}" already has an entry for locale "${locale}"`,
        );
      }
    }

    const enabledPluginIds = await this.getEnabledPluginIds(tenantId);
    const actorId = input.actorId ?? null;

    const transformed = await this.pluginHost.runHook(
      "beforeCreate",
      {
        tenantId,
        actorId,
        contentTypeSlug,
        payload: input.data,
      },
      enabledPluginIds,
    );

    const schema = compileEntryDataSchema(contentType.fields, this.pluginHost);
    const parsedData = schema.safeParse(transformed);
    if (!parsedData.success) {
      throw new CoreValidationError("Entry data validation failed", parsedData.error.flatten());
    }

    const entry = await this.repo.createEntry(tenantId, {
      contentTypeId: contentType.id,
      translationGroupId: input.translationGroupId,
      locale,
      status,
      scheduledAt,
      data: parsedData.data,
      publishedAt: status === "published" ? new Date() : null,
      createdBy: attributedUserId(actorId, input.actorType),
    });

    await this.repo.createEntryVersion(tenantId, {
      entryId: entry.id,
      version: entry.version,
      status: entry.status,
      locale: entry.locale,
      data: entry.data,
      note: input.note ?? "Initial version",
      createdBy: attributedUserId(actorId, input.actorType),
    });

    await this.pluginHost.runHook(
      "afterCreate",
      {
        tenantId,
        actorId,
        contentTypeSlug,
        payload: entry.data,
      },
      enabledPluginIds,
    );

    if (status === "published") {
      await this.pluginHost.runHook(
        "afterPublish",
        {
          tenantId,
          actorId,
          contentTypeSlug,
          payload: entry.data,
        },
        enabledPluginIds,
      );
    }

    return entry;
  }

  async listEntries(
    tenantId: string,
    contentTypeSlug: string,
    filter?: ListEntriesFilter & { fallback?: boolean },
  ): Promise<ResolvedContentEntryRecord[]> {
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const normalizedFilter: ListEntriesFilter = {
      status: filter?.status !== undefined ? this.validateStatus(filter.status) : undefined,
      locale: filter?.locale,
      limit: filter?.limit,
      offset: filter?.offset,
    };

    if (filter?.fallback === true && normalizedFilter.locale) {
      const tenant = await this.requireTenantById(tenantId);
      const requestedEntries = await this.repo.listEntries(tenantId, contentType.id, {
        status: normalizedFilter.status,
        locale: normalizedFilter.locale,
      });

      if (normalizedFilter.locale === tenant.defaultLocale) {
        const start = normalizedFilter.offset ?? 0;
        const end = normalizedFilter.limit !== undefined ? start + normalizedFilter.limit : undefined;
        return requestedEntries.slice(start, end).map((entry) => ({
          ...entry,
          resolvedLocale: entry.locale,
          isFallback: false,
        }));
      }

      const defaultEntries = await this.repo.listEntries(tenantId, contentType.id, {
        status: normalizedFilter.status,
        locale: tenant.defaultLocale,
      });

      const requestedGroupIds = new Set(requestedEntries.map((entry) => entry.translationGroupId));
      const merged: ResolvedContentEntryRecord[] = [
        ...requestedEntries.map((entry) => ({
          ...entry,
          resolvedLocale: entry.locale,
          isFallback: false,
        })),
        ...defaultEntries
          .filter((entry) => !requestedGroupIds.has(entry.translationGroupId))
          .map((entry) => ({
            ...entry,
            resolvedLocale: entry.locale,
            isFallback: true,
          })),
      ];

      merged.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const start = normalizedFilter.offset ?? 0;
      const end = normalizedFilter.limit !== undefined ? start + normalizedFilter.limit : undefined;
      return merged.slice(start, end);
    }

    return this.repo.listEntries(tenantId, contentType.id, normalizedFilter);
  }

  async getEntry(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
  ): Promise<ContentEntryRecord> {
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const entry = await this.repo.getEntryById(tenantId, contentType.id, entryId);
    if (!entry) {
      throw new CoreNotFoundError(`Entry "${entryId}" not found in "${contentTypeSlug}"`);
    }
    return entry;
  }

  async updateEntry(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    input: {
      locale?: string;
      status?: ContentStatus;
      scheduledAt?: string | Date | null;
      note?: string;
      data?: Record<string, unknown>;
      actorId?: string | null;
      actorType?: AuditActorType;
    },
  ): Promise<ContentEntryRecord> {
    const tenant = await this.requireTenantById(tenantId);
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const existing = await this.repo.getEntryById(tenantId, contentType.id, entryId);
    if (!existing) {
      throw new CoreNotFoundError(`Entry "${entryId}" not found in "${contentTypeSlug}"`);
    }

    if (input.locale !== undefined && !tenant.locales.includes(input.locale)) {
      throw new CoreValidationError(
        `Locale "${input.locale}" is not enabled for tenant "${tenant.slug}"`,
      );
    }

    const nextStatus =
      input.status !== undefined ? this.validateStatus(input.status) : existing.status;
    const nextScheduledAt =
      nextStatus === "scheduled"
        ? input.scheduledAt !== undefined
          ? parseOptionalDate(input.scheduledAt)
          : existing.scheduledAt
        : null;

    assertValidWorkflowTransition(existing.status, nextStatus, nextScheduledAt);

    if (
      input.data !== undefined &&
      (!input.data || typeof input.data !== "object" || Array.isArray(input.data))
    ) {
      throw new CoreValidationError("Entry data must be a plain object");
    }

    const candidateData = input.data ? { ...existing.data, ...input.data } : { ...existing.data };
    const enabledPluginIds = await this.getEnabledPluginIds(tenantId);
    const actorId = input.actorId ?? null;

    let transformed = await this.pluginHost.runHook(
      "beforeUpdate",
      {
        tenantId,
        actorId,
        contentTypeSlug,
        payload: candidateData,
      },
      enabledPluginIds,
    );

    const schema = compileEntryDataSchema(contentType.fields, this.pluginHost);
    const parsedData = schema.safeParse(transformed);
    if (!parsedData.success) {
      throw new CoreValidationError("Entry data validation failed", parsedData.error.flatten());
    }
    transformed = parsedData.data;

    const transitioningToPublished = nextStatus === "published" && existing.status !== "published";
    let publishedAt = existing.publishedAt;

    if (transitioningToPublished) {
      transformed = await this.pluginHost.runHook(
        "beforePublish",
        {
          tenantId,
          actorId,
          contentTypeSlug,
          payload: transformed,
        },
        enabledPluginIds,
      );
      publishedAt = new Date();
    }

    const updated = await this.repo.updateEntry(tenantId, contentType.id, entryId, {
      locale: input.locale,
      status: nextStatus,
      scheduledAt: nextScheduledAt,
      data: transformed,
      version: existing.version + 1,
      publishedAt,
      updatedBy: attributedUserId(actorId, input.actorType),
    });
    if (!updated) {
      throw new CoreNotFoundError(`Entry "${entryId}" not found in "${contentTypeSlug}"`);
    }

    await this.repo.createEntryVersion(tenantId, {
      entryId: updated.id,
      version: updated.version,
      status: updated.status,
      locale: updated.locale,
      data: updated.data,
      note: input.note ?? null,
      createdBy: attributedUserId(actorId, input.actorType),
    });

    await this.pluginHost.runHook(
      "afterUpdate",
      {
        tenantId,
        actorId,
        contentTypeSlug,
        payload: updated.data,
      },
      enabledPluginIds,
    );

    if (transitioningToPublished) {
      await this.pluginHost.runHook(
        "afterPublish",
        {
          tenantId,
          actorId,
          contentTypeSlug,
          payload: updated.data,
        },
        enabledPluginIds,
      );
    }

    return updated;
  }

  async deleteEntry(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    actorId?: string | null,
  ): Promise<void> {
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const existing = await this.repo.getEntryById(tenantId, contentType.id, entryId);
    if (!existing) {
      throw new CoreNotFoundError(`Entry "${entryId}" not found in "${contentTypeSlug}"`);
    }

    const enabledPluginIds = await this.getEnabledPluginIds(tenantId);
    const resolvedActor = actorId ?? null;

    await this.pluginHost.runHook(
      "beforeDelete",
      {
        tenantId,
        actorId: resolvedActor,
        contentTypeSlug,
        payload: existing.data,
      },
      enabledPluginIds,
    );

    const deleted = await this.repo.deleteEntry(tenantId, contentType.id, entryId);
    if (!deleted) {
      throw new CoreNotFoundError(`Entry "${entryId}" not found in "${contentTypeSlug}"`);
    }

    await this.pluginHost.runHook(
      "afterDelete",
      {
        tenantId,
        actorId: resolvedActor,
        contentTypeSlug,
        payload: existing.data,
      },
      enabledPluginIds,
    );
  }

  async listEntryVersions(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
  ): Promise<ContentEntryVersionRecord[]> {
    await this.getEntry(tenantId, contentTypeSlug, entryId);
    return this.repo.listEntryVersions(tenantId, entryId);
  }

  async diffEntryVersions(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    fromVersion: number,
    toVersion: number,
  ): Promise<{ fromVersion: number; toVersion: number; changes: FieldDiffEntry[] }> {
    await this.getEntry(tenantId, contentTypeSlug, entryId);
    const fromSnap = await this.repo.getEntryVersion(tenantId, entryId, fromVersion);
    if (!fromSnap) {
      throw new CoreNotFoundError(`Version ${fromVersion} not found for entry "${entryId}"`);
    }
    const toSnap = await this.repo.getEntryVersion(tenantId, entryId, toVersion);
    if (!toSnap) {
      throw new CoreNotFoundError(`Version ${toVersion} not found for entry "${entryId}"`);
    }
    return {
      fromVersion,
      toVersion,
      changes: diffEntryData(fromSnap.data, toSnap.data),
    };
  }

  async rollbackEntry(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    targetVersion: number,
    actorId?: string | null,
    actorType?: AuditActorType,
  ): Promise<ContentEntryRecord> {
    await this.getEntry(tenantId, contentTypeSlug, entryId);
    const snapshot = await this.repo.getEntryVersion(tenantId, entryId, targetVersion);
    if (!snapshot) {
      throw new CoreNotFoundError(`Version ${targetVersion} not found for entry "${entryId}"`);
    }
    return this.updateEntry(tenantId, contentTypeSlug, entryId, {
      data: snapshot.data,
      note: `Rollback to v${targetVersion}`,
      actorId,
      actorType,
    });
  }

  async listEntryTranslations(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
  ): Promise<{ translationGroupId: string; translations: ContentEntryRecord[] }> {
    const contentType = await this.getContentType(tenantId, contentTypeSlug);
    const entry = await this.getEntry(tenantId, contentTypeSlug, entryId);
    const translations = await this.repo.listEntriesByTranslationGroup(
      tenantId,
      contentType.id,
      entry.translationGroupId,
    );
    return {
      translationGroupId: entry.translationGroupId,
      translations,
    };
  }

  async publishDueScheduledEntries(
    now: Date = new Date(),
  ): Promise<{ publishedCount: number; entryIds: string[] }> {
    const due = await this.repo.listDueScheduledEntries(now);
    const entryIds: string[] = [];

    for (const entry of due) {
      const contentType = await this.repo.getContentTypeById(entry.tenantId, entry.contentTypeId);
      if (!contentType) continue;
      await this.updateEntry(entry.tenantId, contentType.slug, entry.id, {
        status: "published",
        note: "Scheduled publish",
      });
      entryIds.push(entry.id);
    }

    return {
      publishedCount: entryIds.length,
      entryIds,
    };
  }

  async createPreviewToken(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    secret: string,
    ttlSeconds?: number,
  ): Promise<{ token: string; expiresAt: Date }> {
    const tenant = await this.requireTenantById(tenantId);
    await this.getEntry(tenantId, contentTypeSlug, entryId);
    return signPreviewToken(
      {
        tenantSlug: tenant.slug,
        contentTypeSlug,
        entryId,
      },
      secret,
      ttlSeconds,
    );
  }

  async resolvePreviewToken(
    token: string,
    secret: string,
  ): Promise<{
    tenant: TenantRecord;
    contentType: ContentTypeRecord;
    entry: ContentEntryRecord;
    expiresAt: Date;
  }> {
    const payload = verifyPreviewToken(token, secret);
    const tenant = await this.getTenantBySlug(payload.tenantSlug);
    const contentType = await this.getContentType(tenant.id, payload.contentTypeSlug);
    const entry = await this.getEntry(tenant.id, payload.contentTypeSlug, payload.entryId);
    return {
      tenant,
      contentType,
      entry,
      expiresAt: new Date(payload.exp * 1000),
    };
  }

  async listTenantPlugins(tenantId: string): Promise<TenantPluginView[]> {
    const records = await this.repo.listTenantPlugins(tenantId);
    const recordMap = new Map<string, TenantPluginRecord>(
      records.map((record) => [record.pluginId, record]),
    );

    return this.pluginHost.listPlugins().map((plugin) => {
      const record = recordMap.get(plugin.id);
      return {
        pluginId: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description ?? null,
        enabled: record ? record.enabled : true,
        settings: record ? record.settings : {},
        updatedAt: record ? record.updatedAt : null,
      };
    });
  }

  async configureTenantPlugin(
    tenantId: string,
    pluginId: string,
    input: { enabled: boolean; settings?: Record<string, unknown> },
  ): Promise<TenantPluginView> {
    const plugin = this.pluginHost.getPlugin(pluginId);
    if (!plugin) {
      throw new CoreNotFoundError(`Plugin "${pluginId}" is not registered`);
    }

    let settings = input.settings ?? {};
    if (plugin.settingsSchema) {
      const parsed = plugin.settingsSchema.safeParse(settings);
      if (!parsed.success) {
        throw new CoreValidationError(
          `Invalid settings for plugin "${pluginId}"`,
          parsed.error.flatten(),
        );
      }
      settings = parsed.data as Record<string, unknown>;
    }

    const record = await this.repo.upsertTenantPlugin(tenantId, pluginId, input.enabled, settings);
    return {
      pluginId: plugin.id,
      name: plugin.name,
      version: plugin.version,
      description: plugin.description ?? null,
      enabled: record.enabled,
      settings: record.settings,
      updatedAt: record.updatedAt,
    };
  }
}
