"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { apiClient } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { useStudio } from "./studio-context";

const PRESERVED_SECTIONS = new Set(["media", "plugins", "dx", "governance"]);

function getPreservedSection(pathname: string | null): string {
  if (!pathname) return "builder";
  const match = /^\/t\/[^/]+\/([^/]+)/.exec(pathname);
  const section = match?.[1] ?? "";
  return PRESERVED_SECTIONS.has(section) ? section : "builder";
}

export function StudioShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const {
    tenants,
    setTenants,
    activeTenantSlug,
    activeTenant,
    contentTypes,
    tenantPlugins,
    mediaAssets,
    apiKeys,
    authUser,
    setAuthUser,
    authMode,
    setAuthMode,
    loading,
    error,
    setError,
    notice,
    flashNotice,
    ensureBootstrapped,
    loadBootstrap,
    resetWorkspaceState,
  } = useStudio();

  const [showNewTenant, setShowNewTenant] = useState(false);
  const [newTenantName, setNewTenantName] = useState("");
  const [newTenantSlug, setNewTenantSlug] = useState("");

  const [showAuthPanel, setShowAuthPanel] = useState(false);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");

  useEffect(() => {
    ensureBootstrapped();
  }, [ensureBootstrapped]);

  async function handleCreateTenant(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiClient.createTenant({
        name: newTenantName.trim(),
        slug: newTenantSlug.trim(),
      });
      setTenants((prev) => [...prev, res.tenant]);
      setNewTenantName("");
      setNewTenantSlug("");
      setShowNewTenant(false);
      flashNotice(`تم إنشاء مساحة العمل "${res.tenant.name}"`);
      if (pathname !== "/") {
        router.push(`/t/${encodeURIComponent(res.tenant.slug)}/builder`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل إنشاء مساحة العمل");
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
      resetWorkspaceState();
      flashNotice("تم تسجيل الخروج");
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تسجيل الخروج");
    }
  }

  const baseTenantHref = activeTenantSlug ? `/t/${encodeURIComponent(activeTenantSlug)}` : "";

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-900/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link href="/" className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            <div>
              <h1 className="text-base font-semibold text-white">Lubarchy CMS</h1>
              <p className="text-xs text-zinc-400">Headless · Multi-tenant · Plugin-First</p>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-3">
            {tenants.length > 0 && (
              <select
                aria-label="اختر مساحة العمل"
                value={activeTenantSlug || tenants[0]?.slug || ""}
                onChange={(e) => {
                  const nextSlug = e.target.value;
                  const section = getPreservedSection(pathname);
                  router.push(`/t/${encodeURIComponent(nextSlug)}/${section}`);
                }}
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
        ) : !activeTenantSlug ? (
          children
        ) : !activeTenant ? (
          <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
            {tenants.length === 0 ? (
              <>
                <h2 className="text-lg font-medium text-white">لا توجد مساحات عمل بعد</h2>
                <p className="mt-2 text-sm text-zinc-400">
                  ابدأ بإنشاء أول مساحة عمل (Tenant) من الزر بالأعلى لإدارة أنواع المحتوى والإضافات.
                </p>
              </>
            ) : (
              <>
                <h2 className="text-lg font-medium text-white">مساحة العمل غير موجودة</h2>
                <p className="mt-2 text-sm text-zinc-400">
                  لم نتمكن من العثور على مساحة العمل <code dir="ltr">{activeTenantSlug}</code>.
                </p>
                <Link
                  href="/"
                  className="mt-4 inline-block rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm text-emerald-300 hover:bg-zinc-800"
                >
                  العودة إلى الرئيسية
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
            <aside className="space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-semibold tracking-wide text-zinc-400">
                    أنواع المحتوى
                  </h2>
                  <Link
                    href={`${baseTenantHref}/builder`}
                    className="text-xs text-emerald-400 hover:text-emerald-300"
                  >
                    + نوع محتوى جديد
                  </Link>
                </div>

                {contentTypes.length === 0 ? (
                  <p className="text-xs text-zinc-500">لا توجد أنواع محتوى بعد.</p>
                ) : (
                  <ul className="space-y-1">
                    {contentTypes.map((ct) => {
                      const href = `${baseTenantHref}/content/${encodeURIComponent(ct.slug)}`;
                      const active = pathname === href;
                      return (
                        <li key={ct.id}>
                          <Link
                            href={href}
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
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <Link
                href={`${baseTenantHref}/media`}
                className={`block w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  pathname === `${baseTenantHref}/media`
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                مكتبة الوسائط (Media) · {mediaAssets.length}
              </Link>

              <Link
                href={`${baseTenantHref}/plugins`}
                className={`block w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  pathname === `${baseTenantHref}/plugins`
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                الإضافات (Plugins) · {tenantPlugins.length}
              </Link>

              <Link
                href={`${baseTenantHref}/dx`}
                className={`block w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  pathname === `${baseTenantHref}/dx`
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                المطورين وAPI (DX) · {apiKeys.length}
              </Link>

              <Link
                href={`${baseTenantHref}/governance`}
                className={`block w-full rounded-xl border px-4 py-3 text-right text-sm transition ${
                  pathname === `${baseTenantHref}/governance`
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800/80"
                }`}
              >
                الأمان والتدقيق (RBAC & Audit)
              </Link>
            </aside>

            <main className="space-y-6">{children}</main>
          </div>
        )}
      </div>
    </div>
  );
}
