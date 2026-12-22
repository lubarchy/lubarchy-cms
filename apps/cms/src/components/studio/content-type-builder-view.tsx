"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { apiClient, type ContentTypeKind, type FieldSchemaConfig } from "@/lib/api-client";
import { useStudio } from "./studio-context";
import { BUILT_IN_TYPES, emptyField, type FieldDraft } from "./studio-utils";

export function ContentTypeBuilderView() {
  const router = useRouter();
  const { activeTenantSlug, customFieldTypes, setContentTypes, setError, flashNotice } =
    useStudio();

  const [ctName, setCtName] = useState("");
  const [ctSlug, setCtSlug] = useState("");
  const [ctKind, setCtKind] = useState<ContentTypeKind>("collection");
  const [ctFields, setCtFields] = useState<FieldDraft[]>([emptyField()]);

  const availableFieldTypes = useMemo(() => {
    const custom = customFieldTypes.map((f) => ({ value: f.type, label: `${f.label} (plugin)` }));
    const builtIn = BUILT_IN_TYPES.map((type) => ({ value: type, label: type }));
    return [...builtIn, ...custom];
  }, [customFieldTypes]);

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
      setCtName("");
      setCtSlug("");
      setCtKind("collection");
      setCtFields([emptyField()]);
      flashNotice(`تم إنشاء نوع المحتوى "${res.contentType.name}"`);
      router.push(
        `/t/${encodeURIComponent(activeTenantSlug)}/content/${encodeURIComponent(res.contentType.slug)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء نوع المحتوى");
    }
  }

  return (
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
                    prev.map((item, i) => (i === index ? { ...item, key: e.target.value } : item)),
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
                    prev.map((item, i) => (i === index ? { ...item, type: e.target.value } : item)),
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
                onClick={() => setCtFields((prev) => prev.filter((_, i) => i !== index))}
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
  );
}
