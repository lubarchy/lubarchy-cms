"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  apiClient,
  type ContentEntryDto,
  type ContentEntryVersionDto,
  type ContentStatus,
  type FieldDiffDto,
  type FieldSchemaConfig,
} from "@/lib/api-client";
import { useStudio } from "./studio-context";
import {
  ALLOWED_UI_TRANSITIONS,
  BUILT_IN_TYPES,
  statusBadgeClass,
  TRANSITION_LABELS,
  WORKFLOW_STATUSES,
} from "./studio-utils";

export function EntriesView({ typeSlug }: { typeSlug: string }) {
  const { activeTenantSlug, activeTenant, contentTypes, mediaAssets, setError, flashNotice } =
    useStudio();

  const selectedType = contentTypes.find((ct) => ct.slug === typeSlug) ?? null;

  const [entries, setEntries] = useState<ContentEntryDto[]>([]);
  const [entryLocale, setEntryLocale] = useState(activeTenant?.defaultLocale ?? "ar");
  const [entryStatus, setEntryStatus] = useState<ContentStatus>("draft");
  const [entryScheduledAt, setEntryScheduledAt] = useState("");
  const [entryTranslationGroupId, setEntryTranslationGroupId] = useState<string | null>(null);
  const [entryValues, setEntryValues] = useState<Record<string, unknown>>({});

  const [filterLocale, setFilterLocale] = useState("");
  const [useFallback, setUseFallback] = useState(false);

  const [openVersionsEntryId, setOpenVersionsEntryId] = useState<string | null>(null);
  const [entryVersions, setEntryVersions] = useState<ContentEntryVersionDto[]>([]);
  const [versionDiffs, setVersionDiffs] = useState<Record<number, FieldDiffDto[]>>({});

  const loadEntries = useCallback(
    async (tenantSlug: string, ctSlug: string, localeFilter: string, fallback: boolean) => {
      if (!tenantSlug || !ctSlug) {
        setEntries([]);
        return;
      }
      try {
        const res = await apiClient.listEntries(tenantSlug, ctSlug, {
          locale: localeFilter || undefined,
          fallback: localeFilter ? fallback : false,
        });
        setEntries(res.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : "فشل تحميل السجلات");
      }
    },
    [setError],
  );

  useEffect(() => {
    if (activeTenant) {
      setEntryLocale(activeTenant.defaultLocale);
    }
  }, [activeTenant]);

  useEffect(() => {
    setEntryValues({});
    setEntryTranslationGroupId(null);
    setOpenVersionsEntryId(null);
    setFilterLocale("");
  }, [activeTenantSlug, typeSlug]);

  useEffect(() => {
    if (activeTenantSlug && selectedType) {
      void loadEntries(activeTenantSlug, selectedType.slug, filterLocale, useFallback);
    }
  }, [activeTenantSlug, selectedType, filterLocale, useFallback, loadEntries]);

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
    [activeTenantSlug, selectedType, setError],
  );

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

  if (!activeTenant) return null;

  if (!selectedType) {
    return (
      <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 text-sm text-zinc-400">
        {contentTypes.length === 0 ? (
          <p>جارٍ تحميل أنواع المحتوى...</p>
        ) : (
          <div className="space-y-3">
            <p>
              لم يتم العثور على نوع المحتوى <code dir="ltr">{typeSlug}</code>.
            </p>
            <Link
              href={`/t/${encodeURIComponent(activeTenantSlug)}/builder`}
              className="inline-block text-emerald-400 hover:text-emerald-300"
            >
              + إنشاء نوع محتوى جديد
            </Link>
          </div>
        )}
      </section>
    );
  }

  return (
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
              إضافة ترجمة جديدة مرتبطة بالمجموعة <code dir="ltr">{entryTranslationGroupId}</code>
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
                    {field.label} <span className="text-zinc-500">({field.type})</span>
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
                <label className="mb-1 block text-xs text-zinc-400">وقت النشر المجدول</label>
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
          <h3 className="text-sm font-semibold text-zinc-200">السجلات ({entries.length})</h3>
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
                                <span className="font-semibold text-white">v{ver.version}</span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] ${statusBadgeClass(ver.status)}`}
                                >
                                  {ver.status}
                                </span>
                                {ver.note && <span className="text-zinc-400">{ver.note}</span>}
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
                              <ul
                                className="mt-2 space-y-1 border-t border-zinc-800 pt-2 text-[11px]"
                                dir="ltr"
                              >
                                {changes.map((diff) => (
                                  <li key={diff.field} className="text-zinc-300">
                                    <span className="text-zinc-400">{diff.field}</span>{" "}
                                    <span className="text-amber-300">[{diff.kind}]</span>{" "}
                                    {diff.before !== undefined && (
                                      <span className="text-rose-300">
                                        {JSON.stringify(diff.before)}
                                      </span>
                                    )}
                                    {diff.before !== undefined && diff.after !== undefined && (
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
  );
}
