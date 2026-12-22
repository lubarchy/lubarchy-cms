"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  apiClient,
  type AuditLogDto,
  type CustomRoleDto,
  type TenantMemberDto,
  type TenantRole,
} from "@/lib/api-client";
import { useStudio } from "./studio-context";
import { ROLE_OPTIONS } from "./studio-utils";

export function GovernanceView() {
  const { activeTenantSlug, setError, flashNotice } = useStudio();

  const [members, setMembers] = useState<TenantMemberDto[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRoleDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [auditFilterType, setAuditFilterType] = useState("");
  const [newMemberUserId, setNewMemberUserId] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<TenantRole>("editor");
  const [newRoleSlug, setNewRoleSlug] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePerms, setNewRolePerms] = useState("content:read, content:write");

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
    [activeTenantSlug, setError],
  );

  useEffect(() => {
    void loadGovernance(auditFilterType);
  }, [loadGovernance, auditFilterType]);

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

  return (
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
                  <span className="text-zinc-500">{new Date(log.createdAt).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
