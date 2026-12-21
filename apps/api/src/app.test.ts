import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { describe, expect, it } from "vitest";
import { InMemoryCmsRepository, signBetterAuthCookieValue } from "@lubarchy/core";
import { definePlugin, z } from "@lubarchy/plugin-sdk";
import { ApiKeysController } from "./api-keys/api-keys.controller.js";
import { AuditController } from "./audit/audit.controller.js";
import { CmsModule } from "./cms/cms.module.js";
import { CoreExceptionFilter } from "./common/core-exception.filter.js";
import { ContentTypesController } from "./content-types/content-types.controller.js";
import { DeliveryController } from "./delivery/delivery.controller.js";
import { DxController } from "./dx/dx.controller.js";
import { EntriesController } from "./entries/entries.controller.js";
import { HealthController } from "./health/health.controller.js";
import { MediaController } from "./media/media.controller.js";
import { PluginsController } from "./plugins/plugins.controller.js";
import { PluginsModule } from "./plugins/plugins.module.js";
import { TenantPluginsController } from "./plugins/tenant-plugins.controller.js";
import { getPreviewSecret } from "./preview/preview-secret.js";
import { PreviewController } from "./preview/preview.controller.js";
import { RbacController } from "./rbac/rbac.controller.js";
import { SchedulerController } from "./scheduler/scheduler.controller.js";
import { TenantsController } from "./tenants/tenants.controller.js";

describe("NestJS + Fastify API full Phase 1 & Phase 2 lifecycle", () => {
  it("handles multi-tenant CRUD, versions/diff/rollback, workflow, i18n fallback, preview tokens, scheduler, and plugins", async () => {
    const samplePlugin = definePlugin({
      id: "seo",
      name: "SEO Pack",
      version: "0.1.0",
      fields: [{ type: "seo-meta", label: "SEO Meta", schema: z.object({ title: z.string() }) }],
      adminSlots: [{ slot: "entry.sidebar", id: "seo-panel", label: "SEO", order: 10 }],
      permissions: [{ key: "plugin:seo:manage", description: "Manage SEO" }],
      hooks: {
        beforeCreate: ({ contentTypeSlug, payload }) => {
          if (contentTypeSlug !== "articles") return payload;
          return {
            ...payload,
            seo: payload.seo ?? { title: `${String(payload.title ?? "")} | SEO` },
          };
        },
      },
    });

    const repo = new InMemoryCmsRepository();
    const secret = getPreviewSecret();
    repo.seedAuthSession({
      sessionId: "sess-admin",
      token: "tok-admin",
      userId: "user-admin",
      email: "admin@lubarchy.test",
      name: "Admin",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    repo.seedAuthSession({
      sessionId: "sess-viewer",
      token: "tok-viewer",
      userId: "user-viewer",
      email: "viewer@lubarchy.test",
      name: "Viewer",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    repo.seedUser({ id: "user-author", name: "Author", email: "author@lubarchy.test" });
    repo.seedAuthSession({
      sessionId: "sess-expired",
      token: "tok-expired",
      userId: "user-admin",
      email: "admin@lubarchy.test",
      name: "Admin",
      expiresAt: new Date(Date.now() - 60_000),
    });

    @Module({
      imports: [
        PluginsModule.register([samplePlugin]),
        CmsModule.register({ repository: repo }),
      ],
      controllers: [
        HealthController,
        PluginsController,
        TenantsController,
        ContentTypesController,
        EntriesController,
        TenantPluginsController,
        PreviewController,
        SchedulerController,
        MediaController,
        ApiKeysController,
        DeliveryController,
        DxController,
        AuditController,
        RbacController,
      ],
    })
    class TestModule {}

    const app = await NestFactory.create<NestFastifyApplication>(
      TestModule,
      new FastifyAdapter(),
      { logger: false },
    );
    app.setGlobalPrefix("api/v1");
    app.useGlobalFilters(new CoreExceptionFilter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    try {
      // Health & global plugins
      const healthRes = await app.inject({ method: "GET", url: "/api/v1/health" });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json()).toEqual({
        name: "lubarchy-cms-api",
        engine: "nestjs-fastify",
        status: "ok",
        mode: "headless-multi-tenant",
        pluginsCount: 2,
      });

      const pluginsRes = await app.inject({ method: "GET", url: "/api/v1/plugins" });
      expect(pluginsRes.statusCode).toBe(200);
      expect(pluginsRes.json().customFields).toEqual([{ type: "seo-meta", label: "SEO Meta" }]);

      // Create two tenants
      const acmeRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants",
        payload: { slug: "acme", name: "Acme" },
      });
      expect(acmeRes.statusCode).toBe(201);

      const otherRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants",
        payload: { slug: "other", name: "Other" },
      });
      expect(otherRes.statusCode).toBe(201);

      // Create content type with built-in + custom plugin field
      const ctRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content-types",
        payload: {
          slug: "articles",
          name: "Articles",
          kind: "collection",
          fields: [
            { key: "title", label: "Title", type: "text", required: true },
            { key: "seo", label: "SEO", type: "seo-meta", required: true },
          ],
        },
      });
      expect(ctRes.statusCode).toBe(201);

      // Create entry -> beforeCreate hook populates seo automatically
      const entryRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: { locale: "ar", status: "draft", data: { title: "Hello" } },
      });
      expect(entryRes.statusCode).toBe(201);
      const entry = entryRes.json().entry;
      expect(entry.data.seo).toEqual({ title: "Hello | SEO" });
      expect(entry.version).toBe(1);
      expect(entry.publishedAt).toBeNull();

      // Invalid entry payload -> 400 VALIDATION_ERROR
      const badEntryRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: { locale: "ar", data: { title: 123, extra: true } },
      });
      expect(badEntryRes.statusCode).toBe(400);
      expect(badEntryRes.json().error).toBe("VALIDATION_ERROR");

      // Cross-tenant isolation -> 404
      const crossTenantRes = await app.inject({
        method: "GET",
        url: `/api/v1/tenants/other/content/articles/${entry.id}`,
      });
      expect(crossTenantRes.statusCode).toBe(404);

      // Update & publish entry -> version increments and publishedAt is set
      const publishRes = await app.inject({
        method: "PATCH",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}`,
        payload: { status: "published", data: { title: "Hello v2" } },
      });
      expect(publishRes.statusCode).toBe(200);
      const published = publishRes.json().entry;
      expect(published.version).toBe(2);
      expect(published.status).toBe("published");
      expect(published.publishedAt).not.toBeNull();

      // Version history, diff & non-destructive rollback
      const versionsRes = await app.inject({
        method: "GET",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}/versions`,
      });
      expect(versionsRes.statusCode).toBe(200);
      expect(versionsRes.json().versions).toHaveLength(2);

      const diffRes = await app.inject({
        method: "GET",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}/versions/diff?from=1&to=2`,
      });
      expect(diffRes.statusCode).toBe(200);
      expect(diffRes.json().changes).toEqual([
        { field: "title", kind: "changed", before: "Hello", after: "Hello v2" },
      ]);

      const rollbackRes = await app.inject({
        method: "POST",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}/rollback`,
        payload: { version: 1 },
      });
      expect(rollbackRes.statusCode).toBe(200);
      expect(rollbackRes.json().entry.version).toBe(3);
      expect(rollbackRes.json().entry.data.title).toBe("Hello");

      // Invalid workflow transition: published -> scheduled returns 400
      const invalidTransRes = await app.inject({
        method: "PATCH",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}`,
        payload: { status: "scheduled", scheduledAt: new Date(Date.now() + 60_000).toISOString() },
      });
      expect(invalidTransRes.statusCode).toBe(400);
      expect(invalidTransRes.json().error).toBe("VALIDATION_ERROR");

      // i18n translations + fallback
      const arOnlyRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: { locale: "ar", status: "draft", data: { title: "Arabic Only" } },
      });
      expect(arOnlyRes.statusCode).toBe(201);

      const enTransRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: {
          translationGroupId: entry.translationGroupId,
          locale: "en",
          status: "draft",
          data: { title: "Hello EN" },
        },
      });
      expect(enTransRes.statusCode).toBe(201);

      const fallbackRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/content/articles?locale=en&fallback=true",
      });
      expect(fallbackRes.statusCode).toBe(200);
      const fallbackEntries = fallbackRes.json().entries as Array<{
        id: string;
        isFallback: boolean;
        resolvedLocale: string;
      }>;
      expect(fallbackEntries.find((e) => e.id === enTransRes.json().entry.id)?.isFallback).toBe(
        false,
      );
      expect(fallbackEntries.find((e) => e.id === arOnlyRes.json().entry.id)?.isFallback).toBe(
        true,
      );

      // Signed preview token & tampered token rejection
      const previewTokenRes = await app.inject({
        method: "POST",
        url: `/api/v1/tenants/acme/content/articles/${arOnlyRes.json().entry.id}/preview-token`,
        payload: { ttlSeconds: 300 },
      });
      expect(previewTokenRes.statusCode).toBe(200);
      const token = previewTokenRes.json().token as string;

      const previewRes = await app.inject({
        method: "GET",
        url: `/api/v1/preview?token=${encodeURIComponent(token)}`,
      });
      expect(previewRes.statusCode).toBe(200);
      expect(previewRes.json().entry.data.title).toBe("Arabic Only");

      const tamperedRes = await app.inject({
        method: "GET",
        url: `/api/v1/preview?token=${encodeURIComponent(`${token}tampered`)}`,
      });
      expect(tamperedRes.statusCode).toBe(400);

      // Scheduled entry & scheduler publish-due endpoint
      const scheduledAt = new Date(Date.now() + 60_000);
      const scheduledRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: {
          locale: "ar",
          status: "scheduled",
          scheduledAt: scheduledAt.toISOString(),
          data: { title: "Scheduled Post" },
        },
      });
      expect(scheduledRes.statusCode).toBe(201);

      const schedulerRes = await app.inject({
        method: "POST",
        url: "/api/v1/scheduler/publish-due",
        payload: { now: new Date(scheduledAt.getTime() + 1000).toISOString() },
      });
      expect(schedulerRes.statusCode).toBe(200);
      expect(schedulerRes.json().publishedCount).toBe(1);
      expect(schedulerRes.json().entryIds).toEqual([scheduledRes.json().entry.id]);

      // Phase 3 Media Library (DAM): folder, presigned upload, confirm, usage block, force delete
      const folderRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/media/folders",
        payload: { name: "Covers" },
      });
      expect(folderRes.statusCode).toBe(201);
      const folderId = folderRes.json().folder.id as string;

      const uploadReqRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/media/assets/upload-url",
        payload: {
          filename: "article-cover.webp",
          mimeType: "image/webp",
          sizeBytes: 4096,
          folderId,
          tags: ["cover"],
        },
      });
      expect(uploadReqRes.statusCode).toBe(201);
      const assetId = uploadReqRes.json().asset.id as string;
      expect(uploadReqRes.json().upload.url).toContain("X-Amz-Algorithm=AWS4-HMAC-SHA256");

      const confirmRes = await app.inject({
        method: "POST",
        url: `/api/v1/tenants/acme/media/assets/${assetId}/confirm`,
        payload: { width: 1200, height: 630, focalPoint: { x: 0.5, y: 0.5 } },
      });
      expect(confirmRes.statusCode).toBe(200);
      expect(confirmRes.json().asset.status).toBe("ready");

      const bannersCtRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content-types",
        payload: {
          slug: "banners",
          name: "Banners",
          kind: "collection",
          fields: [{ key: "image", label: "Image", type: "media", required: true }],
        },
      });
      expect(bannersCtRes.statusCode).toBe(201);

      const bannersEntryRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/banners",
        payload: { locale: "ar", data: { image: assetId } },
      });
      expect(bannersEntryRes.statusCode).toBe(201);

      const usageRes = await app.inject({
        method: "GET",
        url: `/api/v1/tenants/acme/media/assets/${assetId}/usage`,
      });
      expect(usageRes.statusCode).toBe(200);
      expect(usageRes.json().usageCount).toBe(1);

      const blockedDeleteRes = await app.inject({
        method: "DELETE",
        url: `/api/v1/tenants/acme/media/assets/${assetId}`,
      });
      expect(blockedDeleteRes.statusCode).toBe(409);
      expect(blockedDeleteRes.json().error).toBe("CONFLICT");

      const forceDeleteRes = await app.inject({
        method: "DELETE",
        url: `/api/v1/tenants/acme/media/assets/${assetId}?force=true`,
      });
      expect(forceDeleteRes.statusCode).toBe(200);

      // Phase 4: Scoped API keys, Delivery API, OpenAPI & TypeScript DX generators
      const mediaKeyRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/api-keys",
        payload: { name: "Media Only", scopes: ["media:read"] },
      });
      expect(mediaKeyRes.statusCode).toBe(201);
      const mediaRawKey = mediaKeyRes.json().rawKey as string;

      const deliveryKeyRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/api-keys",
        payload: { name: "Web Client", scopes: ["delivery:read"] },
      });
      expect(deliveryKeyRes.statusCode).toBe(201);
      const deliveryKeyId = deliveryKeyRes.json().apiKey.id as string;
      const deliveryRawKey = deliveryKeyRes.json().rawKey as string;
      expect("keyHash" in deliveryKeyRes.json().apiKey).toBe(false);

      // An API key can write content; it is not a user, so created_by stays empty
      const writerKeyRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/api-keys",
        payload: { name: "Importer", scopes: ["content:write"] },
      });
      expect(writerKeyRes.statusCode).toBe(201);
      const writerRawKey = writerKeyRes.json().rawKey as string;
      const keyEntryRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { authorization: `Bearer ${writerRawKey}` },
        payload: { locale: "ar", status: "draft", data: { title: "Imported" } },
      });
      expect(keyEntryRes.statusCode).toBe(201);
      expect(keyEntryRes.json().entry.createdBy).toBeNull();

      // No key -> 401
      const noAuthRes = await app.inject({
        method: "GET",
        url: "/api/v1/delivery/acme/articles",
      });
      expect(noAuthRes.statusCode).toBe(401);

      // Insufficient scope -> 403
      const forbiddenRes = await app.inject({
        method: "GET",
        url: "/api/v1/delivery/acme/articles",
        headers: { authorization: `Bearer ${mediaRawKey}` },
      });
      expect(forbiddenRes.statusCode).toBe(403);

      // Valid delivery key -> 200 with only published articles + field projection
      const deliveredRes = await app.inject({
        method: "GET",
        url: "/api/v1/delivery/acme/articles?fields=title",
        headers: { authorization: `Bearer ${deliveryRawKey}` },
      });
      expect(deliveredRes.statusCode).toBe(200);
      expect(deliveredRes.json().meta.total).toBeGreaterThanOrEqual(2);
      expect(deliveredRes.json().data[0]?.data.seo).toBeUndefined();

      // OpenAPI 3.1 spec & TypeScript types
      const openApiRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/dx/openapi.json",
      });
      expect(openApiRes.statusCode).toBe(200);
      expect(openApiRes.json().openapi).toBe("3.1.0");
      expect(openApiRes.json().components.schemas.Articles).toBeDefined();

      const typesRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/dx/types.ts",
      });
      expect(typesRes.statusCode).toBe(200);
      expect(typesRes.body).toContain("export interface ArticlesFields");

      // Revoke key -> 401 on subsequent delivery call
      const revokeRes = await app.inject({
        method: "DELETE",
        url: `/api/v1/tenants/acme/api-keys/${deliveryKeyId}`,
      });
      expect(revokeRes.statusCode).toBe(200);

      const revokedDeliveryRes = await app.inject({
        method: "GET",
        url: "/api/v1/delivery/acme/articles",
        headers: { authorization: `Bearer ${deliveryRawKey}` },
      });
      expect(revokedDeliveryRes.statusCode).toBe(401);

      // Phase 5: Granular RBAC enforcement, custom roles, audit logs, and webhook deliveries
      for (const [userId, role] of [
        ["user-viewer", "viewer"],
        ["user-author", "author"],
        ["user-admin", "admin"],
      ] as const) {
        const memberRes = await app.inject({
          method: "PUT",
          url: `/api/v1/tenants/acme/rbac/members/${userId}`,
          payload: { role },
        });
        expect(memberRes.statusCode).toBe(200);
      }

      // A member must be an existing user: unknown ids get 404, not a database error
      const ghostMemberRes = await app.inject({
        method: "PUT",
        url: "/api/v1/tenants/acme/rbac/members/ghost-user",
        payload: { role: "viewer" },
      });
      expect(ghostMemberRes.statusCode).toBe(404);

      // Viewer can read entries but cannot create or delete
      const viewerRead = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { "x-user-id": "user-viewer" },
      });
      expect(viewerRead.statusCode).toBe(200);

      const viewerWrite = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { "x-user-id": "user-viewer" },
        payload: { locale: "ar", status: "draft", data: { title: "Denied" } },
      });
      expect(viewerWrite.statusCode).toBe(403);

      // Author can create drafts but cannot publish or manage plugins
      const authorDraft = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { "x-user-id": "user-author" },
        payload: { locale: "ar", status: "draft", data: { title: "Author Draft" } },
      });
      expect(authorDraft.statusCode).toBe(201);

      const authorPublish = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { "x-user-id": "user-author" },
        payload: { locale: "ar", status: "published", data: { title: "Blocked Publish" } },
      });
      expect(authorPublish.statusCode).toBe(403);

      const authorPlugin = await app.inject({
        method: "PUT",
        url: "/api/v1/tenants/acme/plugins/seo",
        headers: { "x-user-id": "user-author" },
        payload: { enabled: false },
      });
      expect(authorPlugin.statusCode).toBe(403);

      // Stranger denied
      const strangerRead = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { "x-user-id": "stranger" },
      });
      expect(strangerRead.statusCode).toBe(403);

      // Admin creates custom role, checks audit logs & webhook delivery logs
      const customRoleRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/rbac/roles",
        headers: { "x-user-id": "user-admin" },
        payload: { slug: "translator", name: "Translator", permissions: ["content:write"] },
      });
      expect(customRoleRes.statusCode).toBe(201);

      const auditRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/audit-logs",
        headers: { "x-user-id": "user-admin" },
      });
      expect(auditRes.statusCode).toBe(200);
      const auditActions = (auditRes.json().logs as Array<{ action: string }>).map((l) => l.action);
      expect(auditActions).toContain("entry.created");
      expect(auditActions).toContain("role.created");

      const deliveriesRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/plugins/webhooks/deliveries",
        headers: { "x-user-id": "user-admin" },
      });
      expect(deliveriesRes.statusCode).toBe(200);
      expect(Array.isArray(deliveriesRes.json().deliveries)).toBe(true);

      // Better Auth signed session cookie authentication over Fastify
      const adminCookie = `better-auth.session_token=${signBetterAuthCookieValue("tok-admin", secret)}`;
      const viewerCookie = `better-auth.session_token=${signBetterAuthCookieValue("tok-viewer", secret)}`;
      const expiredCookie = `better-auth.session_token=${signBetterAuthCookieValue("tok-expired", secret)}`;

      const cookieAdminAudit = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/audit-logs",
        headers: { cookie: adminCookie },
      });
      expect(cookieAdminAudit.statusCode).toBe(200);

      const cookieViewerWrite = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        headers: { cookie: viewerCookie },
        payload: { locale: "ar", status: "draft", data: { title: "Denied via Cookie" } },
      });
      expect(cookieViewerWrite.statusCode).toBe(403);

      const tamperedCookieRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/audit-logs",
        headers: { cookie: `${adminCookie}x` },
      });
      expect(tamperedCookieRes.statusCode).toBe(401);

      const expiredCookieRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/audit-logs",
        headers: { cookie: expiredCookie },
      });
      expect(expiredCookieRes.statusCode).toBe(401);

      // Creator auto-ownership & user-scoped tenant listing
      const ownedTenantRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants",
        headers: { cookie: adminCookie },
        payload: { slug: "admin-space", name: "Admin Space" },
      });
      expect(ownedTenantRes.statusCode).toBe(201);

      const adminTenantsRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants",
        headers: { cookie: adminCookie },
      });
      expect(adminTenantsRes.statusCode).toBe(200);
      expect(
        (adminTenantsRes.json().tenants as Array<{ slug: string }>).map((t) => t.slug),
      ).toEqual(["acme", "admin-space"]);

      const ownedCtRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/admin-space/content-types",
        headers: { cookie: adminCookie },
        payload: {
          slug: "notes",
          name: "Notes",
          kind: "collection",
          fields: [{ key: "body", label: "Body", type: "text", required: true }],
        },
      });
      expect(ownedCtRes.statusCode).toBe(201);

      // DX endpoints now enforce tenant RBAC
      const strangerDxRes = await app.inject({
        method: "GET",
        url: "/api/v1/tenants/acme/dx/openapi.json",
        headers: { "x-user-id": "stranger" },
      });
      expect(strangerDxRes.statusCode).toBe(403);

      // Scheduler secret enforcement (timing-safe)
      const prevSchedulerSecret = process.env.SCHEDULER_SECRET;
      process.env.SCHEDULER_SECRET = "test-scheduler-secret-32-chars!!";
      try {
        const missingSecretRes = await app.inject({
          method: "POST",
          url: "/api/v1/scheduler/publish-due",
        });
        expect(missingSecretRes.statusCode).toBe(401);

        const wrongSecretRes = await app.inject({
          method: "POST",
          url: "/api/v1/scheduler/publish-due",
          headers: { "x-scheduler-secret": "wrong-secret" },
        });
        expect(wrongSecretRes.statusCode).toBe(401);

        const okSecretRes = await app.inject({
          method: "POST",
          url: "/api/v1/scheduler/publish-due",
          headers: { "x-scheduler-secret": "test-scheduler-secret-32-chars!!" },
        });
        expect(okSecretRes.statusCode).toBe(200);
      } finally {
        if (prevSchedulerSecret === undefined) {
          delete process.env.SCHEDULER_SECRET;
        } else {
          process.env.SCHEDULER_SECRET = prevSchedulerSecret;
        }
      }

      // Disable plugin for acme -> hook no longer auto-fills required seo field
      const disableRes = await app.inject({
        method: "PUT",
        url: "/api/v1/tenants/acme/plugins/seo",
        payload: { enabled: false },
      });
      expect(disableRes.statusCode).toBe(200);
      expect(disableRes.json().plugin.enabled).toBe(false);

      const secondEntryRes = await app.inject({
        method: "POST",
        url: "/api/v1/tenants/acme/content/articles",
        payload: { locale: "ar", data: { title: "No Hook" } },
      });
      expect(secondEntryRes.statusCode).toBe(400);
      expect(secondEntryRes.json().error).toBe("VALIDATION_ERROR");

      // Delete entry and verify 404
      const deleteRes = await app.inject({
        method: "DELETE",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}`,
      });
      expect(deleteRes.statusCode).toBe(200);

      const afterDeleteRes = await app.inject({
        method: "GET",
        url: `/api/v1/tenants/acme/content/articles/${entry.id}`,
      });
      expect(afterDeleteRes.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
