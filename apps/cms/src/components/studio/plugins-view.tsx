"use client";

import { useCallback, useEffect, useState } from "react";
import { apiClient, type TenantPluginDto, type WebhookDeliveryDto } from "@/lib/api-client";
import { useStudio } from "./studio-context";

export function PluginsView() {
  const { activeTenantSlug, tenantPlugins, setTenantPlugins, setError, flashNotice } = useStudio();

  const [editingPluginId, setEditingPluginId] = useState<string | null>(null);
  const [pluginSettingsDraft, setPluginSettingsDraft] = useState<string>("{}");
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliveryDto[]>([]);

  const loadWebhookDeliveries = useCallback(async () => {
    if (!activeTenantSlug) return;
    try {
      const res = await apiClient.listWebhookDeliveries(activeTenantSlug);
      setWebhookDeliveries(res.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحميل سجل الـ Webhooks");
    }
  }, [activeTenantSlug, setError]);

  useEffect(() => {
    void loadWebhookDeliveries();
  }, [loadWebhookDeliveries]);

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

  return (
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
                        <p className="mt-0.5 text-xs text-zinc-400">{plugin.description}</p>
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
                            setPluginSettingsDraft(JSON.stringify(plugin.settings ?? {}, null, 2));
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
  );
}
