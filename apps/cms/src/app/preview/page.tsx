"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { apiClient, type PreviewResponseDto } from "@/lib/api-client";

function PreviewContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [data, setData] = useState<PreviewResponseDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!token) {
        setError("رابط المعاينة غير صالح: رمز التحقق (token) مفقود.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await apiClient.resolvePreview(token);
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "فشل التحقق من رمز المعاينة");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-6 py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <Link href="/" className="text-sm text-emerald-400 hover:text-emerald-300">
          ← العودة إلى لوحة التحكم
        </Link>
        <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
          معاينة مباشرة (Live Preview)
        </span>
      </div>

      {loading ? (
        <p className="text-sm text-zinc-400">جارٍ التحقق من رمز المعاينة...</p>
      ) : error ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
          {error}
        </div>
      ) : data ? (
        <article className="space-y-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6">
          <header className="space-y-3 border-b border-zinc-800 pb-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-200">
                {data.tenant.name} ({data.tenant.slug})
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-200">
                {data.contentType.name} ({data.contentType.slug})
              </span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300">
                {data.entry.status}
              </span>
              <span className="text-zinc-400">locale: {data.entry.locale}</span>
              <span className="text-zinc-500">v{data.entry.version}</span>
            </div>
            <p className="text-xs text-zinc-400">
              تنتهي صلاحية رابط المعاينة في: {new Date(data.expiresAt).toLocaleString()}
            </p>
          </header>

          <section className="space-y-4">
            {data.contentType.fields.map((field) => {
              const value = data.entry.data[field.key];
              return (
                <div
                  key={field.key}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4"
                >
                  <p className="mb-1 text-xs text-zinc-400">
                    {field.label} <span className="text-zinc-600">({field.key})</span>
                  </p>
                  {typeof value === "object" && value !== null ? (
                    <pre className="overflow-x-auto text-xs text-zinc-200" dir="ltr">
                      {JSON.stringify(value, null, 2)}
                    </pre>
                  ) : (
                    <p className="text-sm text-white">
                      {value === undefined || value === null ? "—" : String(value)}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
        </article>
      ) : null}
    </main>
  );
}

export default function PreviewPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto min-h-screen max-w-4xl px-6 py-10 text-sm text-zinc-400">
          جارٍ تحميل صفحة المعاينة...
        </main>
      }
    >
      <PreviewContent />
    </Suspense>
  );
}
