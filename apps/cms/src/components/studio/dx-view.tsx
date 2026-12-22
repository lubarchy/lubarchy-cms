"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiClient } from "@/lib/api-client";
import { useStudio } from "./studio-context";
import { AVAILABLE_API_SCOPES } from "./studio-utils";

export function DxView() {
  const { activeTenantSlug, apiKeys, setApiKeys, setError, flashNotice } = useStudio();

  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(["delivery:read"]);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [dxTab, setDxTab] = useState<"openapi" | "types">("openapi");
  const [openApiSpecText, setOpenApiSpecText] = useState<string>("");
  const [generatedTypesText, setGeneratedTypesText] = useState<string>("");

  const handleLoadDxArtifacts = useCallback(async () => {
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
  }, [activeTenantSlug, setError]);

  useEffect(() => {
    void handleLoadDxArtifacts();
  }, [handleLoadDxArtifacts]);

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

  return (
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
            <code
              className="mt-2 block break-all rounded bg-zinc-950 p-2 text-emerald-300"
              dir="ltr"
            >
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
                        e.target.checked ? [...prev, scope] : prev.filter((item) => item !== scope),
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
                      <span>آخر استخدام: {new Date(apiKey.lastUsedAt).toLocaleString()}</span>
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
  );
}
