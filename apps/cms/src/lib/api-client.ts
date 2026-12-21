export type ContentTypeKind = "collection" | "singleton";

export type ContentStatus = "draft" | "in_review" | "published" | "scheduled" | "archived";

export interface FieldSchemaConfig {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  localized?: boolean;
  options?: Record<string, unknown>;
}

export interface TenantDto {
  id: string;
  slug: string;
  name: string;
  defaultLocale: string;
  locales: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ContentTypeDto {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  kind: ContentTypeKind;
  fields: FieldSchemaConfig[];
  createdAt: string;
  updatedAt: string;
}

export interface ContentEntryDto {
  id: string;
  tenantId: string;
  contentTypeId: string;
  translationGroupId: string;
  locale: string;
  status: ContentStatus;
  scheduledAt: string | null;
  data: Record<string, unknown>;
  version: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedLocale?: string;
  isFallback?: boolean;
}

export interface ContentEntryVersionDto {
  id: string;
  tenantId: string;
  entryId: string;
  version: number;
  status: ContentStatus;
  locale: string;
  data: Record<string, unknown>;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface FieldDiffDto {
  field: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
}

export interface PreviewResponseDto {
  tenant: TenantDto;
  contentType: ContentTypeDto;
  entry: ContentEntryDto;
  expiresAt: string;
}

export interface GlobalPluginsDto {
  plugins: Array<{ id: string; name: string; version: string; description: string | null }>;
  customFields: Array<{ type: string; label: string }>;
}

export interface TenantPluginDto {
  pluginId: string;
  name: string;
  version: string;
  description: string | null;
  enabled: boolean;
  settings: Record<string, unknown>;
  updatedAt: string | null;
}

export type MediaAssetStatus = "pending" | "ready";

export interface MediaFolderDto {
  id: string;
  tenantId: string;
  parentId: string | null;
  name: string;
  path: string;
  createdAt: string;
}

export interface MediaAssetDto {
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
  focalPoint: { x: number; y: number } | null;
  tags: string[];
  status: MediaAssetStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MediaUsageReferenceDto {
  entryId: string;
  contentTypeId: string;
  contentTypeSlug: string;
  locale: string;
  status: ContentStatus;
  fieldKey: string;
}

export interface PresignedUploadDto {
  url: string;
  method: "PUT" | "GET";
  headers: Record<string, string>;
  expiresAt: string;
}

export interface ApiKeyDto {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export type TenantRole = "owner" | "admin" | "editor" | "author" | "viewer";

export interface TenantMemberDto {
  id: string;
  tenantId: string;
  userId: string;
  role: TenantRole;
  createdAt: string;
}

export interface CustomRoleDto {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  permissions: string[];
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  tenantId: string;
  actorId: string | null;
  actorType: "user" | "api_key" | "system";
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WebhookDeliveryDto {
  tenantId: string;
  endpointId: string;
  url: string;
  event: string;
  attempts: number;
  ok: boolean;
  lastStatus: number | null;
  error: string | null;
  timestamp: string;
}

const API_BASE = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"}/api/v1`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { message?: string };
      if (errBody?.message) message = errBody.message;
    } catch {
      // Ignore non-JSON error responses
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export const apiClient = {
  listTenants: () => request<{ tenants: TenantDto[] }>("/tenants"),
  createTenant: (body: { slug: string; name: string; defaultLocale?: string }) =>
    request<{ tenant: TenantDto }>("/tenants", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listContentTypes: (tenantSlug: string) =>
    request<{ contentTypes: ContentTypeDto[] }>(`/tenants/${tenantSlug}/content-types`),
  createContentType: (
    tenantSlug: string,
    body: { slug: string; name: string; kind: ContentTypeKind; fields: FieldSchemaConfig[] },
  ) =>
    request<{ contentType: ContentTypeDto }>(`/tenants/${tenantSlug}/content-types`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteContentType: (tenantSlug: string, slug: string) =>
    request<{ deleted: boolean }>(`/tenants/${tenantSlug}/content-types/${slug}`, {
      method: "DELETE",
    }),

  listEntries: (
    tenantSlug: string,
    contentTypeSlug: string,
    query?: { locale?: string; fallback?: boolean; status?: ContentStatus },
  ) => {
    const params = new URLSearchParams();
    if (query?.locale) params.set("locale", query.locale);
    if (query?.fallback) params.set("fallback", "true");
    if (query?.status) params.set("status", query.status);
    const qs = params.toString();
    return request<{ entries: ContentEntryDto[] }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}${qs ? `?${qs}` : ""}`,
    );
  },
  createEntry: (
    tenantSlug: string,
    contentTypeSlug: string,
    body: {
      translationGroupId?: string;
      locale: string;
      status: ContentStatus;
      scheduledAt?: string | null;
      note?: string;
      data: Record<string, unknown>;
    },
  ) =>
    request<{ entry: ContentEntryDto }>(`/tenants/${tenantSlug}/content/${contentTypeSlug}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateEntry: (
    tenantSlug: string,
    contentTypeSlug: string,
    entryId: string,
    body: {
      status?: ContentStatus;
      scheduledAt?: string | null;
      note?: string;
      data?: Record<string, unknown>;
    },
  ) =>
    request<{ entry: ContentEntryDto }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteEntry: (tenantSlug: string, contentTypeSlug: string, entryId: string) =>
    request<{ deleted: boolean }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}`,
      { method: "DELETE" },
    ),

  listEntryVersions: (tenantSlug: string, contentTypeSlug: string, entryId: string) =>
    request<{ versions: ContentEntryVersionDto[] }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}/versions`,
    ),
  diffEntryVersions: (
    tenantSlug: string,
    contentTypeSlug: string,
    entryId: string,
    from: number,
    to: number,
  ) =>
    request<{ fromVersion: number; toVersion: number; changes: FieldDiffDto[] }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}/versions/diff?from=${from}&to=${to}`,
    ),
  rollbackEntry: (
    tenantSlug: string,
    contentTypeSlug: string,
    entryId: string,
    version: number,
  ) =>
    request<{ entry: ContentEntryDto }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}/rollback`,
      {
        method: "POST",
        body: JSON.stringify({ version }),
      },
    ),
  listEntryTranslations: (tenantSlug: string, contentTypeSlug: string, entryId: string) =>
    request<{ translationGroupId: string; translations: ContentEntryDto[] }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}/translations`,
    ),
  createPreviewToken: (
    tenantSlug: string,
    contentTypeSlug: string,
    entryId: string,
    ttlSeconds?: number,
  ) =>
    request<{ token: string; expiresAt: string; previewUrl: string }>(
      `/tenants/${tenantSlug}/content/${contentTypeSlug}/${entryId}/preview-token`,
      {
        method: "POST",
        body: JSON.stringify(ttlSeconds ? { ttlSeconds } : {}),
      },
    ),
  resolvePreview: (token: string) =>
    request<PreviewResponseDto>(`/preview?token=${encodeURIComponent(token)}`),
  publishDueScheduled: (now?: string) =>
    request<{ publishedCount: number; entryIds: string[] }>("/scheduler/publish-due", {
      method: "POST",
      body: JSON.stringify(now ? { now } : {}),
    }),

  listGlobalPlugins: () => request<GlobalPluginsDto>("/plugins"),
  listTenantPlugins: (tenantSlug: string) =>
    request<{ plugins: TenantPluginDto[] }>(`/tenants/${tenantSlug}/plugins`),
  configureTenantPlugin: (
    tenantSlug: string,
    pluginId: string,
    body: { enabled: boolean; settings?: Record<string, unknown> },
  ) =>
    request<{ plugin: TenantPluginDto }>(`/tenants/${tenantSlug}/plugins/${pluginId}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  listMediaFolders: (tenantSlug: string) =>
    request<{ folders: MediaFolderDto[] }>(`/tenants/${tenantSlug}/media/folders`),
  createMediaFolder: (tenantSlug: string, body: { name: string; parentId?: string | null }) =>
    request<{ folder: MediaFolderDto }>(`/tenants/${tenantSlug}/media/folders`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteMediaFolder: (tenantSlug: string, folderId: string) =>
    request<{ deleted: boolean }>(`/tenants/${tenantSlug}/media/folders/${folderId}`, {
      method: "DELETE",
    }),

  listMediaAssets: (
    tenantSlug: string,
    query?: { folderId?: string; tag?: string; status?: MediaAssetStatus; search?: string },
  ) => {
    const params = new URLSearchParams();
    if (query?.folderId) params.set("folderId", query.folderId);
    if (query?.tag) params.set("tag", query.tag);
    if (query?.status) params.set("status", query.status);
    if (query?.search) params.set("search", query.search);
    const qs = params.toString();
    return request<{ assets: MediaAssetDto[] }>(
      `/tenants/${tenantSlug}/media/assets${qs ? `?${qs}` : ""}`,
    );
  },
  requestMediaUpload: (
    tenantSlug: string,
    body: {
      filename: string;
      mimeType: string;
      sizeBytes: number;
      folderId?: string | null;
      altText?: string | null;
      tags?: string[];
    },
  ) =>
    request<{ asset: MediaAssetDto; upload: PresignedUploadDto }>(
      `/tenants/${tenantSlug}/media/assets/upload-url`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  confirmMediaUpload: (
    tenantSlug: string,
    assetId: string,
    body?: {
      width?: number | null;
      height?: number | null;
      altText?: string | null;
      focalPoint?: { x: number; y: number } | null;
      tags?: string[];
    },
  ) =>
    request<{ asset: MediaAssetDto }>(`/tenants/${tenantSlug}/media/assets/${assetId}/confirm`, {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  updateMediaAsset: (
    tenantSlug: string,
    assetId: string,
    body: {
      folderId?: string | null;
      altText?: string | null;
      tags?: string[];
      focalPoint?: { x: number; y: number } | null;
    },
  ) =>
    request<{ asset: MediaAssetDto }>(`/tenants/${tenantSlug}/media/assets/${assetId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  getMediaAssetUsage: (tenantSlug: string, assetId: string) =>
    request<{ assetId: string; usageCount: number; references: MediaUsageReferenceDto[] }>(
      `/tenants/${tenantSlug}/media/assets/${assetId}/usage`,
    ),
  deleteMediaAsset: (tenantSlug: string, assetId: string, force = false) =>
    request<{ deleted: boolean }>(
      `/tenants/${tenantSlug}/media/assets/${assetId}${force ? "?force=true" : ""}`,
      { method: "DELETE" },
    ),

  listApiKeys: (tenantSlug: string) =>
    request<{ apiKeys: ApiKeyDto[] }>(`/tenants/${tenantSlug}/api-keys`),
  createApiKey: (
    tenantSlug: string,
    body: { name: string; scopes: string[]; expiresAt?: string | null },
  ) =>
    request<{ apiKey: ApiKeyDto; rawKey: string }>(`/tenants/${tenantSlug}/api-keys`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  revokeApiKey: (tenantSlug: string, apiKeyId: string) =>
    request<{ deleted: boolean }>(`/tenants/${tenantSlug}/api-keys/${apiKeyId}`, {
      method: "DELETE",
    }),

  getOpenApiSpec: (tenantSlug: string) =>
    request<Record<string, unknown>>(`/tenants/${tenantSlug}/dx/openapi.json`),
  getGeneratedTypes: async (tenantSlug: string): Promise<string> => {
    const res = await fetch(`${API_BASE}/tenants/${tenantSlug}/dx/types.ts`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Failed to fetch TypeScript types (${res.status})`);
    return res.text();
  },

  listWebhookDeliveries: (tenantSlug: string) =>
    request<{ deliveries: WebhookDeliveryDto[] }>(
      `/tenants/${tenantSlug}/plugins/webhooks/deliveries`,
    ),

  listAuditLogs: (
    tenantSlug: string,
    query?: { resourceType?: string; action?: string; limit?: number },
  ) => {
    const params = new URLSearchParams();
    if (query?.resourceType) params.set("resourceType", query.resourceType);
    if (query?.action) params.set("action", query.action);
    if (query?.limit) params.set("limit", String(query.limit));
    const qs = params.toString();
    return request<{ logs: AuditLogDto[] }>(
      `/tenants/${tenantSlug}/audit-logs${qs ? `?${qs}` : ""}`,
    );
  },

  listTenantMembers: (tenantSlug: string) =>
    request<{ members: TenantMemberDto[] }>(`/tenants/${tenantSlug}/rbac/members`),
  assignTenantMember: (tenantSlug: string, userId: string, role: TenantRole) =>
    request<{ member: TenantMemberDto }>(`/tenants/${tenantSlug}/rbac/members/${userId}`, {
      method: "PUT",
      body: JSON.stringify({ role }),
    }),
  removeTenantMember: (tenantSlug: string, userId: string) =>
    request<{ deleted: boolean }>(`/tenants/${tenantSlug}/rbac/members/${userId}`, {
      method: "DELETE",
    }),

  listRbacRoles: (tenantSlug: string) =>
    request<{
      builtInRoles: Record<string, string[]>;
      customRoles: CustomRoleDto[];
      pluginPermissions: Array<{ key: string; description: string }>;
    }>(`/tenants/${tenantSlug}/rbac/roles`),
  createCustomRole: (
    tenantSlug: string,
    body: { slug: string; name: string; permissions: string[] },
  ) =>
    request<{ role: CustomRoleDto }>(`/tenants/${tenantSlug}/rbac/roles`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteCustomRole: (tenantSlug: string, roleSlug: string) =>
    request<{ deleted: boolean }>(`/tenants/${tenantSlug}/rbac/roles/${roleSlug}`, {
      method: "DELETE",
    }),
};
