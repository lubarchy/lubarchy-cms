import { describe, expect, it } from "vitest";
import { z } from "zod";
import { definePlugin } from "@lubarchy/plugin-sdk";
import { CoreConflictError, CoreNotFoundError, CoreValidationError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "./cms-service.js";

describe("CmsService", () => {
  function setup() {
    const repo = new InMemoryCmsRepository();
    const host = new PluginHost();
    const events: string[] = [];

    host.register(
      definePlugin({
        id: "slugify",
        name: "Slugify",
        version: "1.0.0",
        settingsSchema: z.object({ prefix: z.string().min(1) }),
        hooks: {
          beforeCreate: ({ contentTypeSlug, payload }) => {
            if (contentTypeSlug !== "posts") return payload;
            events.push("beforeCreate");
            const title = typeof payload.title === "string" ? payload.title : "";
            return {
              ...payload,
              slug: payload.slug ?? title.toLowerCase().trim().replaceAll(/\s+/g, "-"),
            };
          },
          beforeUpdate: ({ payload }) => {
            events.push("beforeUpdate");
            return payload;
          },
          beforePublish: ({ payload }) => {
            events.push("beforePublish");
            return payload;
          },
          afterPublish: () => {
            events.push("afterPublish");
          },
          beforeDelete: () => {
            events.push("beforeDelete");
          },
        },
      }),
    );

    const cms = new CmsService(repo, host);
    return { cms, events, host, repo };
  }

  it("isolates content types and entries between tenants", async () => {
    const { cms } = setup();
    const tenantA = await cms.createTenant({ slug: "acme", name: "Acme" });
    const tenantB = await cms.createTenant({ slug: "other", name: "Other" });

    await cms.createContentType(tenantA.id, {
      slug: "articles",
      name: "Articles",
      fields: [{ key: "title", label: "Title", type: "text", required: true }],
    });

    const entry = await cms.createEntry(tenantA.id, "articles", {
      data: { title: "Secret" },
    });

    await expect(cms.getContentType(tenantB.id, "articles")).rejects.toThrow(CoreNotFoundError);
    await expect(cms.getEntry(tenantB.id, "articles", entry.id)).rejects.toThrow(CoreNotFoundError);
  });

  it("enforces singleton uniqueness per locale", async () => {
    const { cms } = setup();
    const tenant = await cms.createTenant({ slug: "site", name: "Site" });
    await cms.createContentType(tenant.id, {
      slug: "settings",
      name: "Settings",
      kind: "singleton",
      fields: [{ key: "siteName", label: "Site Name", type: "text", required: true }],
    });

    await cms.createEntry(tenant.id, "settings", {
      locale: "ar",
      data: { siteName: "لوبارشي" },
    });

    await expect(
      cms.createEntry(tenant.id, "settings", {
        locale: "ar",
        data: { siteName: "Duplicate" },
      }),
    ).rejects.toThrow(CoreConflictError);

    // Different locale is allowed
    const enEntry = await cms.createEntry(tenant.id, "settings", {
      locale: "en",
      data: { siteName: "Lubarchy" },
    });
    expect(enEntry.locale).toBe("en");
  });

  it("chains lifecycle hooks, increments versions, and respects per-tenant plugin disable", async () => {
    const { cms, events } = setup();
    const tenant = await cms.createTenant({ slug: "lubarchy", name: "Lubarchy" });

    await cms.createContentType(tenant.id, {
      slug: "posts",
      name: "Posts",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "slug", label: "Slug", type: "slug", required: true },
      ],
    });

    const created = await cms.createEntry(tenant.id, "posts", {
      data: { title: "First Post" },
    });
    expect(created.data.slug).toBe("first-post");
    expect(created.version).toBe(1);
    expect(created.publishedAt).toBeNull();
    expect(events).toEqual(["beforeCreate"]);

    const published = await cms.updateEntry(tenant.id, "posts", created.id, {
      status: "published",
      data: { title: "Updated Post" },
    });
    expect(published.version).toBe(2);
    expect(published.publishedAt).toBeInstanceOf(Date);
    expect(events).toEqual(["beforeCreate", "beforeUpdate", "beforePublish", "afterPublish"]);

    await cms.deleteEntry(tenant.id, "posts", created.id);
    expect(events).toContain("beforeDelete");

    // Plugin settings validation
    await expect(
      cms.configureTenantPlugin(tenant.id, "slugify", {
        enabled: true,
        settings: { prefix: "" },
      }),
    ).rejects.toThrow(CoreValidationError);

    // Disable plugin for this tenant -> slugify hook no longer auto-fills slug
    await cms.configureTenantPlugin(tenant.id, "slugify", {
      enabled: false,
      settings: { prefix: "ok" },
    });

    await expect(
      cms.createEntry(tenant.id, "posts", {
        data: { title: "No Hook" },
      }),
    ).rejects.toThrow(CoreValidationError);
  });

  it("records immutable version snapshots, diffs, and rolls back non-destructively", async () => {
    const { cms } = setup();
    const tenant = await cms.createTenant({ slug: "ver", name: "Versioning" });
    await cms.createContentType(tenant.id, {
      slug: "docs",
      name: "Docs",
      fields: [{ key: "title", label: "Title", type: "text", required: true }],
    });

    const v1 = await cms.createEntry(tenant.id, "docs", { data: { title: "Draft 1" } });
    const v2 = await cms.updateEntry(tenant.id, "docs", v1.id, {
      data: { title: "Draft 2" },
      note: "Edited title",
    });
    expect(v2.version).toBe(2);

    const diff = await cms.diffEntryVersions(tenant.id, "docs", v1.id, 1, 2);
    expect(diff.changes).toEqual([
      { field: "title", kind: "changed", before: "Draft 1", after: "Draft 2" },
    ]);

    const v3 = await cms.rollbackEntry(tenant.id, "docs", v1.id, 1);
    expect(v3.version).toBe(3);
    expect(v3.data.title).toBe("Draft 1");

    const versions = await cms.listEntryVersions(tenant.id, "docs", v1.id);
    expect(versions.map((v) => v.version)).toEqual([3, 2, 1]);
  });

  it("enforces workflow transitions, links i18n translations with fallback, and publishes scheduled entries", async () => {
    const { cms, events } = setup();
    const tenant = await cms.createTenant({
      slug: "global",
      name: "Global",
      defaultLocale: "ar",
      locales: ["ar", "en"],
    });
    await cms.createContentType(tenant.id, {
      slug: "news",
      name: "News",
      fields: [{ key: "title", label: "Title", type: "text", required: true }],
    });

    const arEntry = await cms.createEntry(tenant.id, "news", {
      locale: "ar",
      status: "archived",
      data: { title: "خبر قديم" },
    });

    await expect(
      cms.updateEntry(tenant.id, "news", arEntry.id, { status: "published" }),
    ).rejects.toThrow(CoreValidationError);

    // Unsupported locale rejected
    await expect(
      cms.createEntry(tenant.id, "news", {
        locale: "fr",
        data: { title: "Bonjour" },
      }),
    ).rejects.toThrow(CoreValidationError);

    // Translation group + fallback resolution
    const arOnly = await cms.createEntry(tenant.id, "news", {
      locale: "ar",
      data: { title: "عربي فقط" },
    });
    const enTranslated = await cms.createEntry(tenant.id, "news", {
      translationGroupId: arEntry.translationGroupId,
      locale: "en",
      data: { title: "Archived News" },
    });

    const group = await cms.listEntryTranslations(tenant.id, "news", arEntry.id);
    expect(group.translations.map((t) => t.locale)).toEqual(["ar", "en"]);

    const enWithFallback = await cms.listEntries(tenant.id, "news", {
      locale: "en",
      fallback: true,
    });
    expect(enWithFallback.find((e) => e.id === enTranslated.id)?.isFallback).toBe(false);
    expect(enWithFallback.find((e) => e.id === arOnly.id)?.isFallback).toBe(true);
    expect(enWithFallback.find((e) => e.id === arOnly.id)?.resolvedLocale).toBe("ar");

    // Scheduled publishing fires publish hooks
    const scheduledTime = new Date(Date.now() + 60_000);
    const scheduled = await cms.createEntry(tenant.id, "news", {
      locale: "ar",
      status: "scheduled",
      scheduledAt: scheduledTime,
      data: { title: "مجدول" },
    });
    events.length = 0;

    const result = await cms.publishDueScheduledEntries(new Date(scheduledTime.getTime() + 1000));
    expect(result.publishedCount).toBe(1);
    expect(result.entryIds).toEqual([scheduled.id]);
    expect(events).toEqual(["beforeUpdate", "beforePublish", "afterPublish"]);
  });
});
