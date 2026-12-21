import { describe, expect, it } from "vitest";
import { signBetterAuthCookieValue } from "../auth/better-auth-session.js";
import { CoreConflictError, CoreUnauthorizedError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { ApiKeyService } from "../services/api-key-service.js";
import { AuditService } from "../services/audit-service.js";
import { CmsService } from "../services/cms-service.js";
import { MediaService } from "../services/media-service.js";
import { RbacService } from "../services/rbac-service.js";
import { SessionService } from "../services/session-service.js";
import type { AuthSessionRecord, CmsRepository } from "./cms-repository.js";

const S3_CONFIG = {
  endpoint: "http://localhost:9000",
  region: "us-east-1",
  bucket: "lubarchy-media",
  accessKeyId: "minioadmin",
  secretAccessKey: "minioadmin",
};

const AUTH_SECRET = "persistence-test-secret-32-chars!";

export function describeFullCmsPersistence(
  label: string,
  createFixture: () => Promise<{
    repo: CmsRepository;
    seedUser: (user: { id: string; name: string; email: string }) => Promise<void>;
    seedSession: (session: AuthSessionRecord) => Promise<void>;
  }>,
): void {
  describe(`Full CMS persistence (${label})`, () => {
    it("persists tenants, user scoping, content versions, i18n, and scheduled publishing", async () => {
      const { repo, seedUser } = await createFixture();
      const cms = new CmsService(repo, new PluginHost());
      const rbac = new RbacService(repo, new PluginHost());

      await seedUser({ id: "u-a", name: "Alice", email: "alice@lubarchy.test" });
      await seedUser({ id: "u-b", name: "Bob", email: "bob@lubarchy.test" });

      const tA = await cms.createTenant({
        slug: "tenant-a",
        name: "Tenant A",
        defaultLocale: "ar",
        locales: ["ar", "en"],
      });
      const tB = await cms.createTenant({ slug: "tenant-b", name: "Tenant B" });

      await rbac.assignMemberRole(tA.id, "u-a", "owner");
      await rbac.assignMemberRole(tB.id, "u-b", "owner");

      const aliceTenants = await cms.listTenantsForUser("u-a");
      expect(aliceTenants.map((t) => t.slug)).toEqual(["tenant-a"]);

      await cms.createContentType(tA.id, {
        slug: "articles",
        name: "Articles",
        kind: "collection",
        fields: [{ key: "title", label: "Title", type: "text", required: true }],
      });

      const arEntry = await cms.createEntry(tA.id, "articles", {
        locale: "ar",
        status: "draft",
        data: { title: "النسخة الأولى" },
        actorId: "u-a",
        actorType: "user",
      });
      const v2 = await cms.updateEntry(tA.id, "articles", arEntry.id, {
        data: { title: "النسخة الثانية" },
        note: "Updated title",
        actorId: "u-a",
        actorType: "user",
      });
      expect(v2.version).toBe(2);

      const rolled = await cms.rollbackEntry(tA.id, "articles", arEntry.id, 1, "u-a");
      expect(rolled.version).toBe(3);
      expect(rolled.data.title).toBe("النسخة الأولى");

      const fallbackList = await cms.listEntries(tA.id, "articles", {
        locale: "en",
        fallback: true,
      });
      expect(fallbackList).toHaveLength(1);
      expect(fallbackList[0]?.isFallback).toBe(true);

      const scheduledAt = new Date(Date.now() + 60_000);
      const scheduled = await cms.createEntry(tA.id, "articles", {
        locale: "en",
        translationGroupId: arEntry.translationGroupId,
        status: "scheduled",
        scheduledAt,
        data: { title: "Scheduled EN" },
      });

      const published = await cms.publishDueScheduledEntries(
        new Date(scheduledAt.getTime() + 1000),
      );
      expect(published.publishedCount).toBe(1);
      expect(published.entryIds).toEqual([scheduled.id]);
    });

    it("persists media folders/assets with set-null folder delete and usage blocking", async () => {
      const { repo } = await createFixture();
      const cms = new CmsService(repo, new PluginHost());
      const media = new MediaService(repo);

      const tenant = await cms.createTenant({ slug: "media-co", name: "Media Co" });
      const folder = await media.createFolder(tenant.id, { name: "Covers" });

      const { asset } = await media.requestUpload(
        tenant.id,
        {
          filename: "hero.webp",
          mimeType: "image/webp",
          sizeBytes: 1024,
          folderId: folder.id,
          tags: ["hero"],
        },
        S3_CONFIG,
      );
      await media.confirmUpload(tenant.id, asset.id, { width: 800, height: 600 });

      await media.deleteFolder(tenant.id, folder.id);
      const afterFolderDelete = await media.getAsset(tenant.id, asset.id);
      expect(afterFolderDelete.folderId).toBeNull();

      await cms.createContentType(tenant.id, {
        slug: "pages",
        name: "Pages",
        fields: [{ key: "cover", label: "Cover", type: "media", required: true }],
      });
      await cms.createEntry(tenant.id, "pages", { data: { cover: asset.id } });

      await expect(media.deleteAsset(tenant.id, asset.id)).rejects.toThrow(CoreConflictError);
      await media.deleteAsset(tenant.id, asset.id, { force: true });
    });

    it("persists API keys, RBAC custom roles, audit logs, and Better Auth session joins", async () => {
      const { repo, seedUser, seedSession } = await createFixture();
      const host = new PluginHost();
      const cms = new CmsService(repo, host);
      const keys = new ApiKeyService(repo);
      const rbac = new RbacService(repo, host);
      const audit = new AuditService(repo);
      const sessions = new SessionService(repo);

      await seedUser({ id: "u-owner", name: "Owner", email: "owner@lubarchy.test" });
      const tenant = await cms.createTenant({ slug: "sec-co", name: "Sec Co" });

      const { apiKey, rawKey } = await keys.createKey(tenant.id, {
        name: "CI Key",
        scopes: ["delivery:read"],
      });
      const authKey = await keys.authenticateKey(rawKey, tenant.id, "delivery:read");
      expect(authKey.id).toBe(apiKey.id);
      const [persistedKey] = await keys.listKeys(tenant.id);
      expect(persistedKey?.lastUsedAt).toBeInstanceOf(Date);
      await keys.revokeKey(tenant.id, apiKey.id);
      await expect(keys.authenticateKey(rawKey, tenant.id, "delivery:read")).rejects.toThrow(
        CoreUnauthorizedError,
      );

      await rbac.assignMemberRole(tenant.id, "u-owner", "owner");
      await rbac.createCustomRole(tenant.id, {
        slug: "reviewer",
        name: "Reviewer",
        permissions: ["content:read", "content:publish"],
      });
      const roles = await rbac.listRoles(tenant.id);
      expect(roles.customRoles.map((r) => r.slug)).toEqual(["reviewer"]);

      await audit.record(tenant.id, {
        actorId: "u-owner",
        actorType: "user",
        action: "tenant.created",
        resourceType: "tenant",
        resourceId: tenant.slug,
      });
      const logs = await audit.list(tenant.id);
      expect(logs).toHaveLength(1);

      await seedSession({
        sessionId: "sess-1",
        token: "tok-pg-valid",
        userId: "u-owner",
        email: "owner@lubarchy.test",
        name: "Owner",
        expiresAt: new Date(Date.now() + 3_600_000),
      });
      const cookie = `better-auth.session_token=${signBetterAuthCookieValue("tok-pg-valid", AUTH_SECRET)}`;
      const verified = await sessions.verifySessionCookie(cookie, AUTH_SECRET);
      expect(verified?.userId).toBe("u-owner");
      expect(verified?.email).toBe("owner@lubarchy.test");
    });
  });
}
