"use client";

import { useState, type FormEvent } from "react";
import { apiClient, type MediaUsageReferenceDto } from "@/lib/api-client";
import { useStudio } from "./studio-context";
import { formatBytes } from "./studio-utils";

export function MediaLibraryView() {
  const {
    activeTenantSlug,
    mediaFolders,
    setMediaFolders,
    mediaAssets,
    setMediaAssets,
    setError,
    flashNotice,
  } = useStudio();

  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [newFolderName, setNewFolderName] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadAltText, setUploadAltText] = useState("");
  const [uploadTags, setUploadTags] = useState("");
  const [mediaUsageMap, setMediaUsageMap] = useState<Record<string, MediaUsageReferenceDto[]>>({});
  const [blockedDeleteAssetId, setBlockedDeleteAssetId] = useState<string | null>(null);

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

  const visibleAssets = mediaAssets.filter((a) => !selectedFolderId || a.folderId === selectedFolderId);

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h2 className="text-lg font-semibold text-white">مكتبة الوسائط (Media Library)</h2>
        <p className="mt-1 text-sm text-zinc-400">
          رفع مباشر عبر Presigned URLs متوافق مع S3 / Cloudflare R2 / MinIO مع تتبّع الاستخدام قبل
          الحذف.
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
          الملفات ({visibleAssets.length})
        </h3>

        {visibleAssets.length === 0 ? (
          <p className="text-sm text-zinc-500">لا توجد ملفات في هذا المجلد بعد.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {visibleAssets.map((asset) => {
              const usage = mediaUsageMap[asset.id];
              return (
                <div
                  key={asset.id}
                  className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-white">{asset.filename}</p>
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

                  {asset.altText && <p className="text-zinc-300">Alt: {asset.altText}</p>}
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
  );
}
