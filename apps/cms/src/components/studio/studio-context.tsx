"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  apiClient,
  type ApiKeyDto,
  type ContentTypeDto,
  type MediaAssetDto,
  type MediaFolderDto,
  type TenantDto,
  type TenantPluginDto,
} from "@/lib/api-client";
import { authClient, type AuthUserDto } from "@/lib/auth-client";

interface StudioContextValue {
  tenants: TenantDto[];
  setTenants: Dispatch<SetStateAction<TenantDto[]>>;
  activeTenantSlug: string;
  activeTenant: TenantDto | null;
  contentTypes: ContentTypeDto[];
  setContentTypes: Dispatch<SetStateAction<ContentTypeDto[]>>;
  tenantPlugins: TenantPluginDto[];
  setTenantPlugins: Dispatch<SetStateAction<TenantPluginDto[]>>;
  mediaFolders: MediaFolderDto[];
  setMediaFolders: Dispatch<SetStateAction<MediaFolderDto[]>>;
  mediaAssets: MediaAssetDto[];
  setMediaAssets: Dispatch<SetStateAction<MediaAssetDto[]>>;
  apiKeys: ApiKeyDto[];
  setApiKeys: Dispatch<SetStateAction<ApiKeyDto[]>>;
  customFieldTypes: Array<{ type: string; label: string }>;
  authUser: AuthUserDto | null;
  setAuthUser: Dispatch<SetStateAction<AuthUserDto | null>>;
  authMode: "signin" | "signup";
  setAuthMode: Dispatch<SetStateAction<"signin" | "signup">>;
  loading: boolean;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  notice: string | null;
  flashNotice: (msg: string) => void;
  ensureBootstrapped: () => void;
  loadBootstrap: () => Promise<TenantDto[]>;
  loadTenantData: (tenantSlug: string) => Promise<void>;
  resetWorkspaceState: () => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

function extractTenantSlug(pathname: string | null): string {
  if (!pathname) return "";
  const match = /^\/t\/([^/]+)/.exec(pathname);
  if (!match?.[1]) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function StudioProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const activeTenantSlug = useMemo(() => extractTenantSlug(pathname), [pathname]);

  const [tenants, setTenants] = useState<TenantDto[]>([]);
  const [contentTypes, setContentTypes] = useState<ContentTypeDto[]>([]);
  const [tenantPlugins, setTenantPlugins] = useState<TenantPluginDto[]>([]);
  const [mediaFolders, setMediaFolders] = useState<MediaFolderDto[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetDto[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyDto[]>([]);
  const [customFieldTypes, setCustomFieldTypes] = useState<Array<{ type: string; label: string }>>(
    [],
  );
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const bootstrappedRef = useRef(false);
  const loadedTenantRef = useRef<string>("");

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 3000);
  }, []);

  const loadBootstrap = useCallback(async (): Promise<TenantDto[]> => {
    setLoading(true);
    setError(null);
    try {
      const [tenantsRes, globalPluginsRes] = await Promise.all([
        apiClient.listTenants(),
        apiClient.listGlobalPlugins(),
      ]);
      setTenants(tenantsRes.tenants);
      setCustomFieldTypes(globalPluginsRes.customFields);
      return tenantsRes.tenants;
    } catch (err) {
      setError(
        `تعذّر الاتصال بخادم API (شغّل pnpm dev:api): ${err instanceof Error ? err.message : "خطأ غير معروف"}`,
      );
      return [];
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
      loadedTenantRef.current = "";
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
      loadedTenantRef.current = tenantSlug;
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل تحميل بيانات مساحة العمل");
    }
  }, []);

  const ensureBootstrapped = useCallback(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void loadBootstrap();
    void authClient.getSession().then((session) => {
      if (session?.user) setAuthUser(session.user);
    });
  }, [loadBootstrap]);

  const resetWorkspaceState = useCallback(() => {
    setTenants([]);
    setContentTypes([]);
    setTenantPlugins([]);
    setMediaFolders([]);
    setMediaAssets([]);
    setApiKeys([]);
    setAuthMode("signin");
    loadedTenantRef.current = "";
  }, []);

  const activeTenant = useMemo(
    () => tenants.find((t) => t.slug === activeTenantSlug) ?? null,
    [tenants, activeTenantSlug],
  );

  useEffect(() => {
    if (!activeTenantSlug) {
      return;
    }
    if (!tenants.some((t) => t.slug === activeTenantSlug)) {
      return;
    }
    if (loadedTenantRef.current === activeTenantSlug) {
      return;
    }
    void loadTenantData(activeTenantSlug);
  }, [activeTenantSlug, tenants, loadTenantData]);

  const value = useMemo<StudioContextValue>(
    () => ({
      tenants,
      setTenants,
      activeTenantSlug,
      activeTenant,
      contentTypes,
      setContentTypes,
      tenantPlugins,
      setTenantPlugins,
      mediaFolders,
      setMediaFolders,
      mediaAssets,
      setMediaAssets,
      apiKeys,
      setApiKeys,
      customFieldTypes,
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
      loadTenantData,
      resetWorkspaceState,
    }),
    [
      tenants,
      activeTenantSlug,
      activeTenant,
      contentTypes,
      tenantPlugins,
      mediaFolders,
      mediaAssets,
      apiKeys,
      customFieldTypes,
      authUser,
      authMode,
      loading,
      error,
      notice,
      flashNotice,
      ensureBootstrapped,
      loadBootstrap,
      loadTenantData,
      resetWorkspaceState,
    ],
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error("useStudio must be used inside StudioProvider");
  }
  return ctx;
}
