"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  apiClient,
  type ApiKeyDto,
  type AuditLogDto,
  type ContentEntryDto,
  type ContentEntryVersionDto,
  type ContentStatus,
  type ContentTypeDto,
  type ContentTypeKind,
  type CustomRoleDto,
  type FieldDiffDto,
  type FieldSchemaConfig,
  type MediaAssetDto,
  type MediaFolderDto,
  type MediaUsageReferenceDto,
  type TenantDto,
  type TenantMemberDto,
  type TenantPluginDto,
  type TenantRole,
  type WebhookDeliveryDto,
} from "@/lib/api-client";
import { authClient, type AuthUserDto } from "@/lib/auth-client";

const BUILT_IN_TYPES = [
  "text",
  "richtext",
  "number",
  "boolean",
  "date",
  "enum",
  "slug",
  "media",
  "json",
  "relation",
];

const WORKFLOW_STATUSES: ContentStatus[] = [
  "draft",
  "in_review",
  "scheduled",
  "published",
  "archived",
];

const TRANSITION_LABELS: Record<ContentStatus, string> = {
  draft: "استعادة كمسودة",
  in_review: "إرسال للمراجعة",
  scheduled: "جدولة",
  published: "نشر",
  archived: "أرشفة",
};

const ALLOWED_UI_TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  draft: ["in_review", "published", "archived"],
  in_review: ["draft", "published", "archived"],
  scheduled: ["draft", "published", "archived"],
  published: ["in_review", "draft", "archived"],
  archived: ["draft"],
};

type ActiveView = "builder" | "entries" | "media" | "plugins" | "dx" | "governance";

const ROLE_OPTIONS: TenantRole[] = ["owner", "admin", "editor", "author", "viewer"];

const AVAILABLE_API_SCOPES = [
  "delivery:read",
  "content:read",
  "content:write",
  "media:read",
  "media:write",
  "plugins:manage",
  "*",
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface FieldDraft {
  key: string;
  label: string;
  type: string;
  required: boolean;
  enumValues: string;
}

function emptyField(): FieldDraft {
  return { key: "", label: "", type: "text", required: false, enumValues: "" };
}

function statusBadgeClass(status: ContentStatus): string {
  switch (status) {
    case "published":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "in_review":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    case "scheduled":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    case "archived":
      return "bg-zinc-500/15 text-zinc-400 border-zinc-600/40";
    default:
      return "bg-zinc-800 text-zinc-300 border-zinc-700";
  }
}

export function CmsStudio() {
  const [tenants, setTenants] = useState<TenantDto[]>([]);
  const [activeTenantSlug, setActiveTenantSlug] = useState<string>("");
  const [contentTypes, setContentTypes] = useState<ContentTypeDto[]>([]);
  const [selectedTypeSlug, setSelectedTypeSlug] = useState<string>("");
  const [entries, setEntries] = useState<ContentEntryDto[]>([]);
  const [tenantPlugins, setTenantPlugins] = useState<TenantPluginDto[]>([]);
  const [customFieldTypes, setCustomFieldTypes] = useState<Array<{ type: string; label: string }>>(
    [],
  );
  const [activeView, setActiveView] = useState<ActiveView>("builder");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tenant creation form
  const [showNewTenant, setShowNewTenant] = useState(false);
  const [newTenantName, setNewTenantName] = useState("");
  const [newTenantSlug, setNewTenantSlug] = useState("");

  // Content type builder state
  const [ctName, setCtName] = useState("");
  const [ctSlug, setCtSlug] = useState("");
  const [ctKind, setCtKind] = useState<ContentTypeKind>("collection");
  const [ctFields, setCtFields] = useState<FieldDraft[]>([emptyField()]);

  // Entry creation state
  const [entryLocale, setEntryLocale] = useState("ar");
  const [entryStatus, setEntryStatus] = useState<ContentStatus>("draft");
  const [entryScheduledAt, setEntryScheduledAt] = useState("");
  const [entryTranslationGroupId, setEntryTranslationGroupId] = useState<string | null>(null);
  const [entryValues, setEntryValues] = useState<Record<string, unknown>>({});

  // Entry list filters
  const [filterLocale, setFilterLocale] = useState("");
  const [useFallback, setUseFallback] = useState(false);

  // Version history state
  const [openVersionsEntryId, setOpenVersionsEntryId] = useState<string | null>(null);
  const [entryVersions, setEntryVersions] = useState<ContentEntryVersionDto[]>([]);
  const [versionDiffs, setVersionDiffs] = useState<Record<number, FieldDiffDto[]>>({});

  // Media Library state
  const [mediaFolders, setMediaFolders] = useState<MediaFolderDto[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetDto[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [newFolderName, setNewFolderName] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadAltText, setUploadAltText] = useState("");
  const [uploadTags, setUploadTags] = useState("");
  const [mediaUsageMap, setMediaUsageMap] = useState<Record<string, MediaUsageReferenceDto[]>>({});
  const [blockedDeleteAssetId, setBlockedDeleteAssetId] = useState<string | null>(null);

  // DX & API Keys state
  const [apiKeys, setApiKeys] = useState<ApiKeyDto[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(["delivery:read"]);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [dxTab, setDxTab] = useState<"openapi" | "types">("openapi");
  const [openApiSpecText, setOpenApiSpecText] = useState<string>("");
  const [generatedTypesText, setGeneratedTypesText] = useState<string>("");

  // Plugin settings & webhook deliveries
  const [editingPluginId, setEditingPluginId] = useState<string | null>(null);
  const [pluginSettingsDraft, setPluginSettingsDraft] = useState<string>("{}");
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliveryDto[]>([]);

  // Governance (RBAC & Audit) state
  const [members, setMembers] = useState<TenantMemberDto[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRoleDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [auditFilterType, setAuditFilterType] = useState("");
  const [newMemberUserId, setNewMemberUserId] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<TenantRole>("editor");
  const [newRoleSlug, setNewRoleSlug] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePerms, setNewRolePerms] = useState("content:read, content:write");

  // Better Auth session UI state
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const [showAuthPanel, setShowAuthPanel] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");

  const availableFieldTypes = useMemo(() => {
    const custom = customFieldTypes.map((f) => ({ value: f.type, label: `${f.label} (plugin)` }));
    const builtIn = BUILT_IN_TYPES.map((type) => ({ value: type, label: type }));
    return [...builtIn, ...custom];
  }, [customFieldTypes]);

  const activeTenant = tenants.find((t) => t.slug === activeTenantSlug) ?? null;
  const selectedType = contentTypes.find((ct) => ct.slug === selectedTypeSlug) ?? null;

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 3000);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tenantsRes, globalPluginsRes] = await Promise.all([
        apiClient.listTenants(),
        apiClient.listGlobalPlugins(),
      ]);
      setTenants(tenantsRes.tenants);
      setCustomFieldTypes(globalPluginsRes.customFields);
      const firstSlug = tenantsRes.tenants[0]?.slug ?? "";
      setActiveTenantSlug((prev) => prev || firstSlug);
    } catch (err) {
      setError(
        `تعذّر الاتصال بخادم API (شغّل pnpm dev:api): ${err instanceof Error ? err.message : "خطأ غير معروف"}`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTenantData = useCallback(async (tenantSlug: string) => {
    if (!tenantSlug) {
      setContentTypes([]);
      setTenantPlugins([]);
      setMediaFolders([]);
      setMediaAssets([]);
      setApiKeys([]);
      return;
    }
    try {
      const [ctRes, pluginsRes, foldersRes, assetsRes, keysRes] = await Promise.all([
        apiClient.listContentTypes(tenantSlug),
        apiClient.listTenantPlugins(tenantSlug),
        apiClient.listMediaFolders(tenantSlug),
        apiClient.listMediaAssets(tenantSlug),
        apiClient.listApiKeys(tenantSlug),
      ]);
      setContentTypes(ctRes.contentTypes);
      setTenantPlugins(pluginsRes.plugins);
      setMediaFolders(foldersRes.folders);
      setMediaAssets(assetsRes.assets);
      setApiKeys(keysRes.apiKeys);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحميل بيانات مساحة العمل");
    }
  }, []);

  const loadEntries = useCallback(
    async (tenantSlug: string, typeSlug: string, localeFilter: string, fallback: boolean) => {
      if (!tenantSlug || !typeSlug) {
        setEntries([]);
        return;
      }
      try {
        const res = await apiClient.listEntries(tenantSlug, typeSlug, {
          locale: localeFilter || undefined,
          fallback: localeFilter ? fallback : false,
        });
        setEntries(res.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : "فشل تحميل السجلات");
      }
    },
    [],
  );

  useEffect(() => {
    void loadBootstrap();
    void authClient.getSession().then((session) => {
      if (session?.user) setAuthUser(session.user);
    });
  }, [loadBootstrap]);

  useEffect(() => {
    if (activeTenant) {
      setEntryLocale(activeTenant.defaultLocale);
    }
  }, [activeTenant]);

  useEffect(() => {
    if (activeTenantSlug) {
      setSelectedTypeSlug("");
      setEntries([]);
      setOpenVersionsEntryId(null);
      setFilterLocale("");
      setEntryTranslationGroupId(null);
      void loadTenantData(activeTenantSlug);
    }
  }, [activeTenantSlug, loadTenantData]);

  useEffect(() => {
    if (activeTenantSlug && selectedTypeSlug) {
      void loadEntries(activeTenantSlug, selectedTypeSlug, filterLocale, useFallback);
    }
  }, [activeTenantSlug, selectedTypeSlug, filterLocale, useFallback, loadEntries]);

  async function handleCreateTenant(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiClient.createTenant({
        name: newTenantName.trim(),
        slug: newTenantSlug.trim(),
      });
      setTenants((prev) => [...prev, res.tenant]);
      setActiveTenantSlug(res.tenant.slug);
      setNewTenantName("");
      setNewTenantSlug("");
      setShowNewTenant(false);
      flashNotice(`تم إنشاء مساحة العمل "${res.tenant.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء مساحة العمل");
    }
  }

  async function handleCreateContentType(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug) return;
    setError(null);

    const fields: FieldSchemaConfig[] = ctFields
      .filter((f) => f.key.trim() && f.label.trim())
      .map((f) => {
        const config: FieldSchemaConfig = {
          key: f.key.trim(),
          label: f.label.trim(),
          type: f.type,
          required: f.required,
        };
        if (f.type === "enum") {
          config.options = {
            values: f.enumValues
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean),
          };
        }
        return config;
      });

    try {
      const res = await apiClient.createContentType(activeTenantSlug, {
        name: ctName.trim(),
        slug: ctSlug.trim(),
        kind: ctKind,
        fields,
      });
      setContentTypes((prev) => [...prev, res.contentType]);
      setSelectedTypeSlug(res.contentType.slug);
      setActiveView("entries");
      setCtName("");
      setCtSlug("");
      setCtKind("collection");
      setCtFields([emptyField()]);
      setEntryValues({});
      setEntryTranslationGroupId(null);
      flashNotice(`تم إنشاء نوع المحتوى "${res.contentType.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء نوع المحتوى");
    }
  }

  async function handleCreateEntry(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !selectedType) return;
    setError(null);

    const data: Record<string, unknown> = {};
    for (const field of selectedType.fields) {
      const raw = entryValues[field.key];
      if (raw === undefined || raw === "") continue;

      if (field.type === "number") {
        data[field.key] = Number(raw);
      } else if (field.type === "boolean") {
        data[field.key] = Boolean(raw);
      } else if (
        field.type === "json" ||
        field.type === "richtext" ||
        !BUILT_IN_TYPES.includes(field.type)
      ) {
        if (typeof raw === "string") {
          const trimmed = raw.trim();
          if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            try {
              data[field.key] = JSON.parse(trimmed) as unknown;
            } catch {
              setError(`صيغة JSON غير صالحة للحقل "${field.label}"`);
              return;
            }
          } else {
            data[field.key] = raw;
          }
        } else {
          data[field.key] = raw;
        }
      } else {
        data[field.key] = raw;
      }
    }

    let scheduledAtIso: string | null = null;
    if (entryStatus === "scheduled") {
      if (!entryScheduledAt) {
        setError("يرجى تحديد تاريخ ووقت الجدولة");
        return;
      }
      scheduledAtIso = new Date(entryScheduledAt).toISOString();
    }

    try {
      await apiClient.createEntry(activeTenantSlug, selectedType.slug, {
        translationGroupId: entryTranslationGroupId ?? undefined,
        locale: entryLocale,
        status: entryStatus,
        scheduledAt: scheduledAtIso,
        data,
      });
      setEntryValues({});
      setEntryScheduledAt("");
      setEntryTranslationGroupId(null);
      await loadEntries(activeTenantSlug, selectedType.slug, filterLocale, useFallback);
      flashNotice("تم حفظ السجل");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل حفظ السجل");
    }
  }

  async function handleTransitionStatus(entry: ContentEntryDto, nextStatus: ContentStatus) {
    if (!activeTenantSlug || !selectedType) return;
    setError(null);
    try {
      await apiClient.updateEntry(activeTenantSlug, selectedType.slug, entry.id, {
        status: nextStatus,
        note: `Status changed to ${nextStatus}`,
      });
      await loadEntries(activeTenantSlug, selectedType.slug, filterLocale, useFallback);
      if (openVersionsEntryId === entry.id) {
        await loadVersionsPanel(entry.id);
      }
      flashNotice(`تم تحديث الحالة إلى ${nextStatus}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحديث الحالة");
    }
  }

  async function handleDeleteEntry(entryId: string) {
    if (!activeTenantSlug || !selectedType) return;
    setError(null);
    try {
      await apiClient.deleteEntry(activeTenantSlug, selectedType.slug, entryId);
      setEntries((prev) => prev.filter((item) => item.id !== entryId));
      if (openVersionsEntryId === entryId) {
        setOpenVersionsEntryId(null);
      }
      flashNotice("تم حذف السجل");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل حذف السجل");
    }
  }

  const loadVersionsPanel = useCallback(
    async (entryId: string) => {
      if (!activeTenantSlug || !selectedType) return;
      try {
        const res = await apiClient.listEntryVersions(activeTenantSlug, selectedType.slug, entryId);
        setEntryVersions(res.versions);

        const diffs: Record<number, FieldDiffDto[]> = {};
        for (let i = 0; i < res.versions.length - 1; i++) {
          const current = res.versions[i];
          const previous = res.versions[i + 1];
          if (!current || !previous) continue;
          const diffRes = await apiClient.diffEntryVersions(
            activeTenantSlug,
            selectedType.slug,
            entryId,
            previous.version,
            current.version,
          );
          diffs[current.version] = diffRes.changes;
        }
        setVersionDiffs(diffs);
      } catch (err) {
        setError(err instanceof Error ? err.message : "فشل تحميل سجل الإصدارات");
      }
    },
    [activeTenantSlug, selectedType],
  );

  async function handleToggleVersions(entryId: string) {
    if (openVersionsEntryId === entryId) {
      setOpenVersionsEntryId(null);
      return;
    }
    setOpenVersionsEntryId(entryId);
    setEntryVersions([]);
    setVersionDiffs({});
    await loadVersionsPanel(entryId);
  }

  async function handleRollback(entryId: string, version: number) {
    if (!activeTenantSlug || !selectedType) return;
    setError(null);
    try {
      await apiClient.rollbackEntry(activeTenantSlug, selectedType.slug, entryId, version);
      await loadEntries(activeTenantSlug, selectedType.slug, filterLocale, useFallback);
      await loadVersionsPanel(entryId);
      flashNotice(`تم استرجاع المحتوى إلى الإصدار v${version}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل استرجاع الإصدار");
    }
  }

  async function handleStartTranslation(entry: ContentEntryDto) {
    if (!activeTenantSlug || !selectedType || !activeTenant) return;
    setError(null);
    try {
      const res = await apiClient.listEntryTranslations(
        activeTenantSlug,
        selectedType.slug,
        entry.id,
      );
      const existingLocales = new Set(res.translations.map((t) => t.locale));
      const nextLocale = activeTenant.locales.find((loc) => !existingLocales.has(loc));
      if (!nextLocale) {
        flashNotice("تمت إضافة ترجمات لجميع لغات مساحة العمل لهذا السجل");
        return;
      }
      setEntryTranslationGroupId(entry.translationGroupId);
      setEntryLocale(nextLocale);
      setEntryStatus("draft");
      setEntryValues({});
      flashNotice(`جاهز لإضافة ترجمة (${nextLocale}) مرتبطة بنفس المجموعة`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تجهيز الترجمة");
    }
  }

  async function handleOpenPreview(entryId: string) {
    if (!activeTenantSlug || !selectedType) return;
    setError(null);
    try {
      const res = await apiClient.createPreviewToken(activeTenantSlug, selectedType.slug, entryId);
      window.open(res.previewUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء رابط المعاينة");
    }
  }

  async function handleTogglePlugin(plugin: TenantPluginDto) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      const res = await apiClient.configureTenantPlugin(activeTenantSlug, plugin.pluginId, {
        enabled: !plugin.enabled,
        settings: plugin.settings,
      });
      setTenantPlugins((prev) =>
        prev.map((item) => (item.pluginId === plugin.pluginId ? res.plugin : item)),
      );
      flashNotice(`تم ${res.plugin.enabled ? "تفعيل" : "تعطيل"} الإضافة "${plugin.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحديث حالة الإضافة");
    }
  }

  async function handleCreateFolder(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !newFolderName.trim()) return;
    setError(null);
    try {
      const res = await apiClient.createMediaFolder(activeTenantSlug, {
        name: newFolderName.trim(),
        parentId: selectedFolderId || null,
      });
      setMediaFolders((prev) => [...prev, res.folder]);
      setNewFolderName("");
      flashNotice(`تم إنشاء المجلد "${res.folder.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء المجلد");
    }
  }

  async function handleUploadMedia(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !uploadFile) return;
    setError(null);
    const tags = uploadTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const { asset, upload } = await apiClient.requestMediaUpload(activeTenantSlug, {
        filename: uploadFile.name,
        mimeType: uploadFile.type || "application/octet-stream",
        sizeBytes: uploadFile.size,
        folderId: selectedFolderId || null,
        altText: uploadAltText.trim() || null,
        tags,
      });

      let putSucceeded = false;
      try {
        const putRes = await fetch(upload.url, {
          method: "PUT",
          headers: upload.headers,
          body: uploadFile,
        });
        putSucceeded = putRes.ok;
      } catch {
        putSucceeded = false;
      }

      if (putSucceeded) {
        const confirmed = await apiClient.confirmMediaUpload(activeTenantSlug, asset.id, {
          altText: uploadAltText.trim() || null,
          tags,
        });
        setMediaAssets((prev) => [confirmed.asset, ...prev]);
        flashNotice(`تم رفع وتأكيد "${confirmed.asset.filename}"`);
      } else {
        setMediaAssets((prev) => [asset, ...prev]);
        flashNotice(
          `تم تسجيل "${asset.filename}" كـ pending (خادم التخزين S3/MinIO غير متاح محلياً — يمكنك التأكيد يدوياً)`,
        );
      }

      setUploadFile(null);
      setUploadAltText("");
      setUploadTags("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل طلب رفع الملف");
    }
  }

  async function handleConfirmAsset(assetId: string) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      const res = await apiClient.confirmMediaUpload(activeTenantSlug, assetId);
      setMediaAssets((prev) => prev.map((a) => (a.id === assetId ? res.asset : a)));
      flashNotice(`تم تأكيد الملف "${res.asset.filename}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تأكيد الملف");
    }
  }

  async function handleCheckAssetUsage(assetId: string) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      const res = await apiClient.getMediaAssetUsage(activeTenantSlug, assetId);
      setMediaUsageMap((prev) => ({ ...prev, [assetId]: res.references }));
      flashNotice(`عدد الاستخدامات: ${res.usageCount}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل التحقق من استخدام الملف");
    }
  }

  async function handleDeleteAsset(assetId: string, force = false) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      await apiClient.deleteMediaAsset(activeTenantSlug, assetId, force);
      setMediaAssets((prev) => prev.filter((a) => a.id !== assetId));
      setBlockedDeleteAssetId((curr) => (curr === assetId ? null : curr));
      flashNotice("تم حذف الملف");
    } catch (err) {
      setBlockedDeleteAssetId(assetId);
      setError(err instanceof Error ? err.message : "فشل حذف الملف");
    }
  }

  async function handleCreateApiKey(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !newKeyName.trim()) return;
    setError(null);
    try {
      const res = await apiClient.createApiKey(activeTenantSlug, {
        name: newKeyName.trim(),
        scopes: newKeyScopes,
      });
      setApiKeys((prev) => [res.apiKey, ...prev]);
      setCreatedRawKey(res.rawKey);
      setNewKeyName("");
      flashNotice(`تم إنشاء المفتاح "${res.apiKey.name}" — انسخه الآن فلن يظهر مرة أخرى`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء مفتاح API");
    }
  }

  async function handleRevokeApiKey(apiKeyId: string) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      await apiClient.revokeApiKey(activeTenantSlug, apiKeyId);
      setApiKeys((prev) => prev.filter((k) => k.id !== apiKeyId));
      flashNotice("تم إلغاء مفتاح API");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إلغاء المفتاح");
    }
  }

  async function handleLoadDxArtifacts() {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      const [spec, ts] = await Promise.all([
        apiClient.getOpenApiSpec(activeTenantSlug),
        apiClient.getGeneratedTypes(activeTenantSlug),
      ]);
      setOpenApiSpecText(JSON.stringify(spec, null, 2));
      setGeneratedTypesText(ts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل توليد ملفات المطورين");
    }
  }

  async function handleSavePluginSettings(plugin: TenantPluginDto) {
    if (!activeTenantSlug) return;
    setError(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(pluginSettingsDraft) as Record<string, unknown>;
    } catch {
      setError("صيغة JSON غير صالحة لإعدادات الإضافة");
      return;
    }
    try {
      const res = await apiClient.configureTenantPlugin(activeTenantSlug, plugin.pluginId, {
        enabled: plugin.enabled,
        settings: parsed,
      });
      setTenantPlugins((prev) =>
        prev.map((item) => (item.pluginId === plugin.pluginId ? res.plugin : item)),
      );
      setEditingPluginId(null);
      flashNotice(`تم حفظ إعدادات "${plugin.name}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل حفظ إعدادات الإضافة");
    }
  }

  const loadWebhookDeliveries = useCallback(async () => {
    if (!activeTenantSlug) return;
    try {
      const res = await apiClient.listWebhookDeliveries(activeTenantSlug);
      setWebhookDeliveries(res.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحميل سجل الـ Webhooks");
    }
  }, [activeTenantSlug]);

  const loadGovernance = useCallback(
    async (resourceType?: string) => {
      if (!activeTenantSlug) return;
      try {
        const [membersRes, rolesRes, logsRes] = await Promise.all([
          apiClient.listTenantMembers(activeTenantSlug),
          apiClient.listRbacRoles(activeTenantSlug),
          apiClient.listAuditLogs(activeTenantSlug, {
            resourceType: resourceType || undefined,
            limit: 50,
          }),
        ]);
        setMembers(membersRes.members);
        setCustomRoles(rolesRes.customRoles);
        setAuditLogs(logsRes.logs);
      } catch (err) {
        setError(err instanceof Error ? err.message : "فشل تحميل بيانات الأمان والتدقيق");
      }
    },
    [activeTenantSlug],
  );

  async function handleAssignMember(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !newMemberUserId.trim()) return;
    setError(null);
    try {
      await apiClient.assignTenantMember(activeTenantSlug, newMemberUserId.trim(), newMemberRole);
      setNewMemberUserId("");
      await loadGovernance(auditFilterType);
      flashNotice("تم تحديث صلاحية العضو");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تعيين العضو");
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!activeTenantSlug) return;
    setError(null);
    try {
      await apiClient.removeTenantMember(activeTenantSlug, userId);
      await loadGovernance(auditFilterType);
      flashNotice("تم حذف العضو");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل حذف العضو");
    }
  }

  async function handleCreateCustomRole(e: FormEvent) {
    e.preventDefault();
    if (!activeTenantSlug || !newRoleSlug.trim() || !newRoleName.trim()) return;
    setError(null);
    try {
      await apiClient.createCustomRole(activeTenantSlug, {
        slug: newRoleSlug.trim(),
        name: newRoleName.trim(),
        permissions: newRolePerms
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean),
      });
      setNewRoleSlug("");
      setNewRoleName("");
      await loadGovernance(auditFilterType);
      flashNotice("تم إنشاء الدور المخصص");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء الدور المخصص");
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res =
        authMode === "signin"
          ? await authClient.signInEmail({ email: authEmail.trim(), password: authPassword })
          : await authClient.signUpEmail({
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
            });
      setAuthUser(res.user);
      setShowAuthPanel(false);
      setAuthPassword("");
      await loadBootstrap();
      flashNotice(`مرحباً ${res.user.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تسجيل الدخول");
    }
  }

  async function handleSignOut() {
    setError(null);
    try {
      await authClient.signOut();
      setAuthUser(null);
      setAuthMode("signin");
      setTenants([]);
      setActiveTenantSlug("");
      setContentTypes([]);
      setSelectedTypeSlug("");
      setEntries([]);
      setTenantPlugins([]);
      setMediaFolders([]);
      setMediaAssets([]);
      setApiKeys([]);
      setCreatedRawKey(null);
      flashNotice("تم تسجيل الخروج");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تسجيل الخروج");
    }
  }

  function renderFieldInput(field: FieldSchemaConfig) {
    const value = entryValues[field.key];
    const commonClass =
      "w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none";

    if (field.type === "boolean") {
      return (
        <label className="flex items-center gap-2 text-sm text-zinc-200">
          <input
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.checked }))}
            className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 text-emerald-500"
          />
          <span>{field.label}</span>
        </label>
      );
    }

    if (field.type === "enum") {
      const vals = Array.isArray(field.options?.values)
        ? field.options.values.map(String)
        : [];
      return (
        <select
          className={commonClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
          required={field.required}
        >
          <option value="">اختر قيمة...</option>
          {vals.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      );
    }

    if (field.type === "number") {
      return (
        <input
          type="number"
          className={commonClass}
          value={value === undefined ? "" : String(value)}
          onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
          required={field.required}
        />
      );
    }

    if (field.type === "media") {
      const readyAssets = mediaAssets.filter((a) => a.status === "ready");
      if (readyAssets.length > 0) {
        return (
          <select
            className={commonClass}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
            required={field.required}
          >
            <option value="">اختر ملفاً من مكتبة الوسائط...</option>
            {readyAssets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.filename} ({asset.mimeType})
              </option>
            ))}
          </select>
        );
      }
    }

    if (field.type === "date") {
      return (
        <input
          type="date"
          className={commonClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
          required={field.required}
        />
      );
    }

    if (
      field.type === "richtext" ||
      field.type === "json" ||
      !BUILT_IN_TYPES.includes(field.type)
    ) {
      return (
        <textarea
          rows={3}
          className={commonClass}
          placeholder={field.type === "json" ? '{"key": "value"}' : "أدخل النص أو JSON..."}
          value={typeof value === "string" ? value : value ? JSON.stringify(value) : ""}
          onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
          required={field.required}
        />
      );
    }

    return (
      <input
        type="text"
        className={commonClass}
        placeholder={field.type === "slug" ? "example-slug" : ""}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => setEntryValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
        required={field.required}
      />
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-900/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <div>
              <h1 className="text-base font-semibold text-white">Lubarchy CMS</h1>
              <p className="text-xs text-zinc-400">Headless · Multi-tenant · Plugin-First</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {tenants.length > 0 && (
              <select
                aria-label="اختر مساحة العمل"
                value={activeTenantSlug}
                onChange={(e) => setActiveTenantSlug(e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                {tenants.map((t) => (
                  <option key={t.id} value={t.slug}>
                    {t.name} ({t.slug})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setShowNewTenant((v) => !v)}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
            >
              + مساحة عمل جديدة
            </button>
            {authUser ? (
              <div className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs">
                <span className="text-zinc-200">{authUser.name}</span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="text-rose-300 hover:text-rose-200"
                >
                  خروج
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthPanel((v) => !v)}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800"
              >
                تسجيل الدخول
              </button>
            )}
          </div>
        </div>

        {showAuthPanel && !authUser && (
          <form
            onSubmit={handleAuthSubmit}
            className="mx-auto flex max-w-7xl flex-wrap items-end gap-3 border-t border-zinc-800 px-6 py-3"
          >
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAuthMode("signin")}
                className={`rounded px-2.5 py-1 ${
                  authMode === "signin"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-zinc-800 text-zinc-300"
                }`}
              >
                دخول
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("signup")}
                className={`rounded px-2.5 py-1 ${
                  authMode === "signup"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-zinc-800 text-zinc-300"
                }`}
              >
                حساب جديد
              </button>
            </div>
            {authMode === "signup" && (
              <input
                type="text"
                required
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
                placeholder="الاسم"
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
              />
            )}
            <input
              type="email"
              required
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="email@example.com"
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
            />
            <input
              type="password"
              required
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="كلمة المرور"
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
            />
            <button
              type="submit"
              className="rounded-lg bg-zinc-100 px-4 py-1.5 text-sm font-medium text-zinc-900 hover:bg-white"
            >
              {authMode === "signin" ? "دخول" : "إنشاء حساب"}
            </button>
          </form>
        )}

        {showNewTenant && (
          <form
            onSubmit={handleCreateTenant}
            className="mx-auto flex max-w-7xl flex-wrap items-end gap-3 border-t border-zinc-800 px-6 py-3"
          >
            <div>
              <label className="mb-1 block text-xs text-zinc-400">الاسم</label>
              <input
                type="text"
                required
                value={newTenantName}
                onChange={(e) => setNewTenantName(e.target.value)}
                placeholder="مثال: لوبارشي"
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">المعرّف (Slug)</label>
              <input
                type="text"
                required
                value={newTenantSlug}
                onChange={(e) => setNewTenantSlug(e.target.value)}
                placeholder="lubarchy-web"
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-zinc-100 px-4 py-1.5 text-sm font-medium text-zinc-900 hover:bg-white"
            >
              إنشاء
            </button>
          </form>
        )}
      </header>

      <div className="mx-auto max-w-7xl px-6 py-6">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-zinc-400">جارٍ تحميل البيانات...</p>
        ) : !activeTenant ? (
          <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
            <h2 className="text-lg font-medium text-white">لا توجد مساحات عمل بعد</h2>
            <p className="mt-2 text-sm text-zinc-400">
              ابدأ بإنشاء أول مساحة عمل (Tenant) من الزر بالأعلى لإدارة أنواع المحتوى والإضافات.
            </p>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
            <aside className="space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-semibold tracking-wide text-zinc-400">
                    أنواع المحتوى
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView("builder");
                      setSelectedTypeSlug("");
                    }}
                    className="text-xs text-emerald-400 hover:text-emerald-300"
                  >
                    + نوع محتوى جديد
                  </button>
                </div>

                {contentTypes.length === 0 ? (
                  <p className="text-xs text-zinc-500">لا توجد أنواع محتوى بعد.</p>
                ) : (
                  <ul className="space-y-1">
                    {contentTypes.map((ct) => {
                      const active = activeView === "entries" && selectedTypeSlug === ct.slug;
                      return (
                        <li key={ct.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTypeSlug(ct.slug);
                              setActiveView("entries");
                              setEntryValues({});
                              setEntryTranslationGroupId(null);
                              setOpenVersionsEntryId(null);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-right text-sm transition ${
                              active
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "text-zinc-300 hover:bg-zinc-800"
                            }`}
                          >
                            <span className="truncate">{ct.name}</span>
                            <span className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              {ct.kind}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveView("media")}
                className={`w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  activeView === "media"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                مكتبة الوسائط (Media) · {mediaAssets.length}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView("plugins");
                  void loadWebhookDeliveries();
                }}
                className={`w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  activeView === "plugins"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                الإضافات (Plugins) · {tenantPlugins.length}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView("dx");
                  void handleLoadDxArtifacts();
                }}
                className={`w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  activeView === "dx"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                المطورين وAPI (DX) · {apiKeys.length}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView("governance");
                  void loadGovernance(auditFilterType);
                }}
                className={`w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  activeView === "governance"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                الأمان والتدقيق (RBAC & Audit)
              </button>
            </aside>

            <main className="space-y-6">
              {activeView === "builder" && (
                <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                  <h2 className="text-lg font-semibold text-white">إنشاء نوع محتوى جديد</h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    يتحوّل التعريف تلقائياً إلى Zod Schema للتحقق في NestJS API ولوحة التحكم.
                  </p>

                  <form onSubmit={handleCreateContentType} className="mt-6 space-y-5">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">الاسم</label>
                        <input
                          type="text"
                          required
                          value={ctName}
                          onChange={(e) => setCtName(e.target.value)}
                          placeholder="المقالات"
                          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">Slug</label>
                        <input
                          type="text"
                          required
                          value={ctSlug}
                          onChange={(e) => setCtSlug(e.target.value)}
                          placeholder="articles"
                          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">النوع</label>
                        <select
                          value={ctKind}
                          onChange={(e) => setCtKind(e.target.value as ContentTypeKind)}
                          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                        >
                          <option value="collection">collection</option>
                          <option value="singleton">singleton</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-zinc-200">الحقول</h3>
                        <button
                          type="button"
                          onClick={() => setCtFields((prev) => [...prev, emptyField()])}
                          className="text-xs text-emerald-400 hover:text-emerald-300"
                        >
                          + إضافة حقل
                        </button>
                      </div>

                      {ctFields.map((field, index) => (
                        <div
                          key={index}
                          className="grid gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 sm:grid-cols-12"
                        >
                          <input
                            type="text"
                            placeholder="key (مثال: title)"
                            value={field.key}
                            onChange={(e) =>
                              setCtFields((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, key: e.target.value } : item,
                                ),
                              )
                            }
                            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-white sm:col-span-3"
                          />
                          <input
                            type="text"
                            placeholder="الاسم الظاهر"
                            value={field.label}
                            onChange={(e) =>
                              setCtFields((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, label: e.target.value } : item,
                                ),
                              )
                            }
                            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-white sm:col-span-3"
                          />
                          <select
                            value={field.type}
                            onChange={(e) =>
                              setCtFields((prev) =>
                                prev.map((item, i) =>
                                  i === index ? { ...item, type: e.target.value } : item,
                                ),
                              )
                            }
                            className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-white sm:col-span-3"
                          >
                            {availableFieldTypes.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1.5 text-xs text-zinc-300 sm:col-span-2">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) =>
                                setCtFields((prev) =>
                                  prev.map((item, i) =>
                                    i === index ? { ...item, required: e.target.checked } : item,
                                  ),
                                )
                              }
                            />
                            مطلوب
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setCtFields((prev) => prev.filter((_, i) => i !== index))
                            }
                            className="text-xs text-rose-400 hover:text-rose-300 sm:col-span-1"
                          >
                            حذف
                          </button>

                          {field.type === "enum" && (
                            <input
                              type="text"
                              placeholder="قيم Enum مفصولة بفاصلة: news, guide, release"
                              value={field.enumValues}
                              onChange={(e) =>
                                setCtFields((prev) =>
                                  prev.map((item, i) =>
                                    i === index ? { ...item, enumValues: e.target.value } : item,
                                  ),
                                )
                              }
                              className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-white sm:col-span-12"
                            />
                          )}
                        </div>
                      ))}
                    </div>

                    <button
                      type="submit"
                      className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
                    >
                      حفظ نوع المحتوى
                    </button>
                  </form>
                </section>
              )}

              {activeView === "entries" && selectedType && (
                <>
                  <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <div className="mb-4 flex items-center justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-semibold text-white">{selectedType.name}</h2>
                        <p className="text-xs text-zinc-400" dir="ltr">
                          /api/v1/tenants/{activeTenantSlug}/content/{selectedType.slug}
                        </p>
                      </div>
                      <span className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300">
                        {selectedType.kind}
                      </span>
                    </div>

                    {entryTranslationGroupId && (
                      <div className="mb-4 flex items-center justify-between rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                        <span>
                          إضافة ترجمة جديدة مرتبطة بالمجموعة{" "}
                          <code dir="ltr">{entryTranslationGroupId}</code>
                        </span>
                        <button
                          type="button"
                          onClick={() => setEntryTranslationGroupId(null)}
                          className="text-sky-300 hover:text-white"
                        >
                          إلغاء الربط
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleCreateEntry} className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        {selectedType.fields.map((field) => (
                          <div key={field.key}>
                            {field.type !== "boolean" && (
                              <label className="mb-1 block text-xs text-zinc-300">
                                {field.label}{" "}
                                <span className="text-zinc-500">({field.type})</span>
                                {field.required && <span className="mr-1 text-rose-400">*</span>}
                              </label>
                            )}
                            {renderFieldInput(field)}
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-end gap-3 pt-2">
                        <div>
                          <label className="mb-1 block text-xs text-zinc-400">اللغة</label>
                          <select
                            value={entryLocale}
                            onChange={(e) => setEntryLocale(e.target.value)}
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                          >
                            {activeTenant.locales.map((loc) => (
                              <option key={loc} value={loc}>
                                {loc}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-zinc-400">الحالة</label>
                          <select
                            value={entryStatus}
                            onChange={(e) => setEntryStatus(e.target.value as ContentStatus)}
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                          >
                            {WORKFLOW_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                        {entryStatus === "scheduled" && (
                          <div>
                            <label className="mb-1 block text-xs text-zinc-400">
                              وقت النشر المجدول
                            </label>
                            <input
                              type="datetime-local"
                              required
                              value={entryScheduledAt}
                              onChange={(e) => setEntryScheduledAt(e.target.value)}
                              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                            />
                          </div>
                        )}
                        <button
                          type="submit"
                          className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
                        >
                          إضافة سجل
                        </button>
                      </div>
                    </form>
                  </section>

                  <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-zinc-200">
                        السجلات ({entries.length})
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <select
                          aria-label="تصفية حسب اللغة"
                          value={filterLocale}
                          onChange={(e) => setFilterLocale(e.target.value)}
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-white"
                        >
                          <option value="">كل اللغات</option>
                          {activeTenant.locales.map((loc) => (
                            <option key={loc} value={loc}>
                              {loc}
                            </option>
                          ))}
                        </select>
                        {filterLocale && (
                          <label className="flex items-center gap-1.5 text-zinc-300">
                            <input
                              type="checkbox"
                              checked={useFallback}
                              onChange={(e) => setUseFallback(e.target.checked)}
                            />
                            استخدام اللغة الاحتياطية (Fallback)
                          </label>
                        )}
                      </div>
                    </div>

                    {entries.length === 0 ? (
                      <p className="text-sm text-zinc-500">لا توجد سجلات لهذا النوع بعد.</p>
                    ) : (
                      <div className="space-y-3">
                        {entries.map((entry) => {
                          const transitions = ALLOWED_UI_TRANSITIONS[entry.status] ?? [];
                          const versionsOpen = openVersionsEntryId === entry.id;
                          return (
                            <div
                              key={entry.id}
                              className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-4">
                                <div className="min-w-0 flex-1 space-y-2">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span
                                      className={`rounded-full border px-2 py-0.5 ${statusBadgeClass(entry.status)}`}
                                    >
                                      {entry.status}
                                    </span>
                                    <span className="text-zinc-400">locale: {entry.locale}</span>
                                    {entry.isFallback && (
                                      <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                                        fallback ({entry.resolvedLocale})
                                      </span>
                                    )}
                                    <span className="text-zinc-500">v{entry.version}</span>
                                    {entry.status === "scheduled" && entry.scheduledAt && (
                                      <span className="text-sky-300">
                                        مجدول: {new Date(entry.scheduledAt).toLocaleString()}
                                      </span>
                                    )}
                                  </div>
                                  <pre
                                    className="overflow-x-auto rounded bg-zinc-900 p-2 text-xs text-zinc-300"
                                    dir="ltr"
                                  >
                                    {JSON.stringify(entry.data, null, 2)}
                                  </pre>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {transitions.map((nextStatus) => (
                                    <button
                                      key={nextStatus}
                                      type="button"
                                      onClick={() => void handleTransitionStatus(entry, nextStatus)}
                                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                                    >
                                      {TRANSITION_LABELS[nextStatus]}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleVersions(entry.id)}
                                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                                  >
                                    الإصدارات
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleStartTranslation(entry)}
                                    className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs text-sky-300 hover:bg-sky-500/20"
                                  >
                                    ترجمة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenPreview(entry.id)}
                                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300 hover:bg-amber-500/20"
                                  >
                                    معاينة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteEntry(entry.id)}
                                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                                  >
                                    حذف
                                  </button>
                                </div>
                              </div>

                              {versionsOpen && (
                                <div className="space-y-2 border-t border-zinc-800 pt-3">
                                  <h4 className="text-xs font-semibold text-zinc-300">
                                    سجل الإصدارات ({entryVersions.length})
                                  </h4>
                                  {entryVersions.map((ver) => {
                                    const changes = versionDiffs[ver.version] ?? [];
                                    return (
                                      <div
                                        key={ver.id}
                                        className="rounded border border-zinc-800 bg-zinc-900/70 p-3 text-xs"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-semibold text-white">
                                              v{ver.version}
                                            </span>
                                            <span
                                              className={`rounded-full border px-2 py-0.5 text-[10px] ${statusBadgeClass(ver.status)}`}
                                            >
                                              {ver.status}
                                            </span>
                                            {ver.note && (
                                              <span className="text-zinc-400">{ver.note}</span>
                                            )}
                                            <span className="text-zinc-500">
                                              {new Date(ver.createdAt).toLocaleString()}
                                            </span>
                                          </div>
                                          {ver.version !== entry.version && (
                                            <button
                                              type="button"
                                              onClick={() => void handleRollback(entry.id, ver.version)}
                                              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20"
                                            >
                                              استرجاع
                                            </button>
                                          )}
                                        </div>

                                        {changes.length > 0 && (
                                          <ul className="mt-2 space-y-1 border-t border-zinc-800 pt-2 text-[11px]" dir="ltr">
                                            {changes.map((diff) => (
                                              <li key={diff.field} className="text-zinc-300">
                                                <span className="text-zinc-400">{diff.field}</span>{" "}
                                                <span className="text-amber-300">[{diff.kind}]</span>{" "}
                                                {diff.before !== undefined && (
                                                  <span className="text-rose-300">
                                                    {JSON.stringify(diff.before)}
                                                  </span>
                                                )}
                                                {diff.before !== undefined &&
                                                  diff.after !== undefined && (
                                                    <span className="text-zinc-500"> → </span>
                                                  )}
                                                {diff.after !== undefined && (
                                                  <span className="text-emerald-300">
                                                    {JSON.stringify(diff.after)}
                                                  </span>
                                                )}
                                              </li>
                                            ))}
                                          </ul>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              )}

              {activeView === "media" && (
                <section className="space-y-6">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <h2 className="text-lg font-semibold text-white">مكتبة الوسائط (DAM)</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                      رفع مباشر عبر Presigned URLs متوافق مع S3 / Cloudflare R2 / MinIO مع تتبّع
                      الاستخدام قبل الحذف.
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedFolderId("")}
                        className={`rounded-lg border px-3 py-1 text-xs ${
                          selectedFolderId === ""
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "border-zinc-700 bg-zinc-950 text-zinc-300"
                        }`}
                      >
                        الكل
                      </button>
                      {mediaFolders.map((folder) => (
                        <button
                          key={folder.id}
                          type="button"
                          onClick={() => setSelectedFolderId(folder.id)}
                          className={`rounded-lg border px-3 py-1 text-xs ${
                            selectedFolderId === folder.id
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-zinc-700 bg-zinc-950 text-zinc-300"
                          }`}
                        >
                          {folder.path}
                        </button>
                      ))}
                      <form onSubmit={handleCreateFolder} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newFolderName}
                          onChange={(e) => setNewFolderName(e.target.value)}
                          placeholder="اسم مجلد جديد"
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-700"
                        >
                          + مجلد
                        </button>
                      </form>
                    </div>

                    <form
                      onSubmit={handleUploadMedia}
                      className="mt-6 grid gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 sm:grid-cols-12"
                    >
                      <input
                        type="file"
                        onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                        className="text-xs text-zinc-300 sm:col-span-4"
                        required
                      />
                      <input
                        type="text"
                        placeholder="النص البديل (Alt text)"
                        value={uploadAltText}
                        onChange={(e) => setUploadAltText(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-white sm:col-span-3"
                      />
                      <input
                        type="text"
                        placeholder="وسوم مفصولة بفاصلة: hero, banner"
                        value={uploadTags}
                        onChange={(e) => setUploadTags(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-white sm:col-span-3"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-emerald-400 sm:col-span-2"
                      >
                        رفع ملف
                      </button>
                    </form>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <h3 className="mb-4 text-sm font-semibold text-zinc-200">
                      الملفات ({mediaAssets.filter((a) => !selectedFolderId || a.folderId === selectedFolderId).length})
                    </h3>

                    {mediaAssets.filter((a) => !selectedFolderId || a.folderId === selectedFolderId).length === 0 ? (
                      <p className="text-sm text-zinc-500">لا توجد ملفات في هذا المجلد بعد.</p>
                    ) : (
                      <div className="grid gap-3 md:grid-cols-2">
                        {mediaAssets
                          .filter((a) => !selectedFolderId || a.folderId === selectedFolderId)
                          .map((asset) => {
                            const usage = mediaUsageMap[asset.id];
                            return (
                              <div
                                key={asset.id}
                                className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-medium text-white">
                                      {asset.filename}
                                    </p>
                                    <p className="text-zinc-400" dir="ltr">
                                      {asset.mimeType} · {formatBytes(asset.sizeBytes)}
                                    </p>
                                    <p className="truncate text-[10px] text-zinc-500" dir="ltr">
                                      id: {asset.id}
                                    </p>
                                  </div>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] ${
                                      asset.status === "ready"
                                        ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                                        : "border-amber-500/30 bg-amber-500/15 text-amber-300"
                                    }`}
                                  >
                                    {asset.status}
                                  </span>
                                </div>

                                {asset.altText && (
                                  <p className="text-zinc-300">Alt: {asset.altText}</p>
                                )}
                                {asset.tags.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {asset.tags.map((tag) => (
                                      <span
                                        key={tag}
                                        className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300"
                                      >
                                        {tag}
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {usage && (
                                  <p className="text-zinc-400">
                                    الاستخدامات: <span className="text-white">{usage.length}</span>
                                    {usage.length > 0 &&
                                      ` (${usage.map((u) => `${u.contentTypeSlug}.${u.fieldKey}`).join(", ")})`}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {asset.status === "pending" && (
                                    <button
                                      type="button"
                                      onClick={() => void handleConfirmAsset(asset.id)}
                                      className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20"
                                    >
                                      تأكيد البيانات الوصفية (وضع محلي)
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void handleCheckAssetUsage(asset.id)}
                                    className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800"
                                  >
                                    التحقق من الاستخدام
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteAsset(asset.id)}
                                    className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                                  >
                                    حذف
                                  </button>
                                  {blockedDeleteAssetId === asset.id && (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteAsset(asset.id, true)}
                                      className="rounded border border-rose-500 bg-rose-500/25 px-2.5 py-1 text-rose-100 hover:bg-rose-500/40"
                                    >
                                      حذف إجباري
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {activeView === "dx" && (
                <section className="space-y-6">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <h2 className="text-lg font-semibold text-white">مفاتيح API (Scoped API Keys)</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                      مفاتيح مصدّقة بصلاحيات محددة للوصول إلى{" "}
                      <code dir="ltr">/api/v1/delivery/{activeTenantSlug}/&lt;contentType&gt;</code>.
                    </p>

                    {createdRawKey && (
                      <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
                        <p className="font-medium">انسخ المفتاح الآن (يظهر مرة واحدة فقط):</p>
                        <code className="mt-2 block break-all rounded bg-zinc-950 p-2 text-emerald-300" dir="ltr">
                          {createdRawKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => setCreatedRawKey(null)}
                          className="mt-2 text-amber-300 underline hover:text-white"
                        >
                          إخفاء
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleCreateApiKey} className="mt-5 space-y-4">
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="min-w-[240px] flex-1">
                          <label className="mb-1 block text-xs text-zinc-400">اسم المفتاح</label>
                          <input
                            type="text"
                            required
                            value={newKeyName}
                            onChange={(e) => setNewKeyName(e.target.value)}
                            placeholder="موقع الويب الرئيسي"
                            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
                          />
                        </div>
                        <button
                          type="submit"
                          className="rounded-lg bg-emerald-500 px-5 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
                        >
                          إنشاء مفتاح
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-3 text-xs">
                        {AVAILABLE_API_SCOPES.map((scope) => {
                          const checked = newKeyScopes.includes(scope);
                          return (
                            <label
                              key={scope}
                              className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-300"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setNewKeyScopes((prev) =>
                                    e.target.checked
                                      ? [...prev, scope]
                                      : prev.filter((item) => item !== scope),
                                  )
                                }
                              />
                              <code dir="ltr">{scope}</code>
                            </label>
                          );
                        })}
                      </div>
                    </form>

                    <div className="mt-6 space-y-2">
                      {apiKeys.length === 0 ? (
                        <p className="text-sm text-zinc-500">لا توجد مفاتيح API بعد.</p>
                      ) : (
                        apiKeys.map((apiKey) => (
                          <div
                            key={apiKey.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs"
                          >
                            <div className="space-y-1">
                              <p className="text-sm font-medium text-white">{apiKey.name}</p>
                              <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                                <code dir="ltr">{apiKey.keyPrefix}…</code>
                                {apiKey.scopes.map((scope) => (
                                  <span
                                    key={scope}
                                    className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300"
                                  >
                                    {scope}
                                  </span>
                                ))}
                                {apiKey.lastUsedAt && (
                                  <span>
                                    آخر استخدام: {new Date(apiKey.lastUsedAt).toLocaleString()}
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRevokeApiKey(apiKey.id)}
                              className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                            >
                              إلغاء
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDxTab("openapi")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                            dxTab === "openapi"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-zinc-800 text-zinc-300"
                          }`}
                        >
                          OpenAPI 3.1 Spec
                        </button>
                        <button
                          type="button"
                          onClick={() => setDxTab("types")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                            dxTab === "types"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-zinc-800 text-zinc-300"
                          }`}
                        >
                          TypeScript Types
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleLoadDxArtifacts()}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        تحديث
                      </button>
                    </div>

                    <pre
                      className="max-h-96 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-200"
                      dir="ltr"
                    >
                      {dxTab === "openapi"
                        ? openApiSpecText || "// اضغط تحديث لتحميل OpenAPI spec"
                        : generatedTypesText || "// اضغط تحديث لتحميل أنواع TypeScript"}
                    </pre>
                  </div>
                </section>
              )}

              {activeView === "governance" && (
                <section className="space-y-6">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <h2 className="text-lg font-semibold text-white">الأعضاء والأدوار (RBAC)</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                      إدارة صلاحيات المستخدمين والأدوار المخصصة لكل مساحة عمل.
                    </p>

                    <form onSubmit={handleAssignMember} className="mt-4 flex flex-wrap items-end gap-3">
                      <input
                        type="text"
                        required
                        value={newMemberUserId}
                        onChange={(e) => setNewMemberUserId(e.target.value)}
                        placeholder="user-id"
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                      />
                      <select
                        value={newMemberRole}
                        onChange={(e) => setNewMemberRole(e.target.value as TenantRole)}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-white"
                      >
                        {ROLE_OPTIONS.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-500 px-4 py-1.5 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
                      >
                        تعيين الدور
                      </button>
                    </form>

                    <div className="mt-4 space-y-2">
                      {members.length === 0 ? (
                        <p className="text-xs text-zinc-500">لا يوجد أعضاء مسجلون بعد.</p>
                      ) : (
                        members.map((member) => (
                          <div
                            key={member.id}
                            className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <code className="text-white" dir="ltr">
                                {member.userId}
                              </code>
                              <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-emerald-300">
                                {member.role}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRemoveMember(member.userId)}
                              className="text-rose-300 hover:text-rose-200"
                            >
                              إزالة
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={handleCreateCustomRole}
                      className="mt-6 grid gap-3 border-t border-zinc-800 pt-5 sm:grid-cols-12"
                    >
                      <input
                        type="text"
                        required
                        value={newRoleSlug}
                        onChange={(e) => setNewRoleSlug(e.target.value)}
                        placeholder="role-slug"
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white sm:col-span-3"
                      />
                      <input
                        type="text"
                        required
                        value={newRoleName}
                        onChange={(e) => setNewRoleName(e.target.value)}
                        placeholder="اسم الدور"
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white sm:col-span-3"
                      />
                      <input
                        type="text"
                        required
                        value={newRolePerms}
                        onChange={(e) => setNewRolePerms(e.target.value)}
                        placeholder="content:read, plugin:seo:manage"
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-white sm:col-span-4"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-white sm:col-span-2"
                      >
                        إنشاء دور
                      </button>
                    </form>

                    {customRoles.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        {customRoles.map((role) => (
                          <span
                            key={role.id}
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-300"
                          >
                            {role.name} ({role.slug}): {role.permissions.join(", ")}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-white">
                        سجل التدقيق (Audit Logs · {auditLogs.length})
                      </h3>
                      <div className="flex items-center gap-2 text-xs">
                        <select
                          aria-label="تصفية سجل التدقيق"
                          value={auditFilterType}
                          onChange={(e) => {
                            setAuditFilterType(e.target.value);
                            void loadGovernance(e.target.value);
                          }}
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-white"
                        >
                          <option value="">كل الموارد</option>
                          <option value="content_type">content_type</option>
                          <option value="content_entry">content_entry</option>
                          <option value="media_asset">media_asset</option>
                          <option value="api_key">api_key</option>
                          <option value="tenant_plugin">tenant_plugin</option>
                          <option value="tenant_member">tenant_member</option>
                          <option value="custom_role">custom_role</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void loadGovernance(auditFilterType)}
                          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1 text-zinc-200 hover:bg-zinc-800"
                        >
                          تحديث
                        </button>
                      </div>
                    </div>

                    {auditLogs.length === 0 ? (
                      <p className="text-sm text-zinc-500">لا توجد أحداث مسجلة بعد.</p>
                    ) : (
                      <div className="space-y-2">
                        {auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                                  {log.action}
                                </span>
                                <span className="text-zinc-300" dir="ltr">
                                  {log.resourceType}:{log.resourceId}
                                </span>
                                <span className="text-zinc-500" dir="ltr">
                                  by {log.actorType}:{log.actorId ?? "unknown"}
                                </span>
                              </div>
                              <span className="text-zinc-500">
                                {new Date(log.createdAt).toLocaleString()}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {activeView === "plugins" && (
                <section className="space-y-6">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <h2 className="text-lg font-semibold text-white">الإضافات (Plugins)</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                      يمكن تفعيل أو تعطيل كل إضافة وتعديل إعداداتها (JSON) لكل مساحة عمل.
                    </p>

                    {tenantPlugins.length === 0 ? (
                      <p className="mt-6 text-sm text-zinc-500">لا توجد إضافات مسجلة حالياً.</p>
                    ) : (
                      <div className="mt-6 space-y-3">
                        {tenantPlugins.map((plugin) => {
                          const isEditing = editingPluginId === plugin.pluginId;
                          return (
                            <div
                              key={plugin.pluginId}
                              className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-4">
                                <div>
                                  <p className="text-sm font-medium text-white">
                                    {plugin.name}{" "}
                                    <span className="text-xs text-zinc-500">v{plugin.version}</span>
                                  </p>
                                  {plugin.description && (
                                    <p className="mt-0.5 text-xs text-zinc-400">
                                      {plugin.description}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingPluginId(null);
                                      } else {
                                        setEditingPluginId(plugin.pluginId);
                                        setPluginSettingsDraft(
                                          JSON.stringify(plugin.settings ?? {}, null, 2),
                                        );
                                      }
                                    }}
                                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                                  >
                                    إعدادات
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleTogglePlugin(plugin)}
                                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                                      plugin.enabled
                                        ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                                        : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
                                    }`}
                                  >
                                    {plugin.enabled ? "مفعّلة" : "معطّلة"}
                                  </button>
                                </div>
                              </div>

                              {isEditing && (
                                <div className="space-y-2 border-t border-zinc-800 pt-3">
                                  <textarea
                                    rows={6}
                                    dir="ltr"
                                    value={pluginSettingsDraft}
                                    onChange={(e) => setPluginSettingsDraft(e.target.value)}
                                    className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-3 font-mono text-xs text-zinc-100"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void handleSavePluginSettings(plugin)}
                                    className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-medium text-zinc-950 hover:bg-emerald-400"
                                  >
                                    حفظ الإعدادات
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">
                        سجل تسليم Webhooks ({webhookDeliveries.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => void loadWebhookDeliveries()}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        تحديث
                      </button>
                    </div>
                    {webhookDeliveries.length === 0 ? (
                      <p className="text-xs text-zinc-500">لا توجد عمليات إرسال Webhooks بعد.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {webhookDeliveries.map((item, idx) => (
                          <div
                            key={`${item.endpointId}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-950/60 p-2.5"
                            dir="ltr"
                          >
                            <span>
                              <strong className={item.ok ? "text-emerald-300" : "text-rose-300"}>
                                {item.ok ? "OK" : "FAIL"}
                              </strong>{" "}
                              {item.event} → {item.url} (attempts: {item.attempts}
                              {item.lastStatus ? `, status: ${item.lastStatus}` : ""})
                            </span>
                            {item.error && <span className="text-rose-300">{item.error}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}
