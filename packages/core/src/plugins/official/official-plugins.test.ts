import { describe, expect, it } from "vitest";
import { PluginHost } from "../host.js";
import { InMemoryCmsRepository } from "../../repositories/in-memory-cms-repository.js";
import { CmsService } from "../../services/cms-service.js";
import {
  WebhookDispatcher,
  createWebhooksPlugin,
  pageBuilderPlugin,
  seoPlugin,
  signWebhookPayload,
  verifyWebhookSignature,
} from "./index.js";

describe("Official SDK plugins", () => {
  it("registers seo, page-builder, and webhooks plugins cleanly and executes hooks + retry", async () => {
    const repo = new InMemoryCmsRepository();
    const host = new PluginHost();
    const receivedHeaders: Array<Record<string, string>> = [];
    let attempts = 0;

    const dispatcher = new WebhookDispatcher(async (_url, init) => {
      attempts += 1;
      receivedHeaders.push(init.headers);
      if (attempts === 1) {
        return { ok: false, status: 500 };
      }
      const valid = verifyWebhookSignature(
        init.body,
        init.headers["X-Lubarchy-Signature"] ?? "",
        "webhook-secret-16+",
      );
      expect(valid).toBe(true);
      return { ok: true, status: 200 };
    });

    host.register(seoPlugin);
    host.register(pageBuilderPlugin);
    host.register(
      createWebhooksPlugin({
        dispatcher,
        retry: { maxAttempts: 3, baseDelayMs: 0 },
        getSettings: async (tenantId) => {
          const rows = await repo.listTenantPlugins(tenantId);
          return rows.find((r) => r.pluginId === "webhooks")?.settings ?? {};
        },
      }),
    );

    const cms = new CmsService(repo, host);
    const tenant = await cms.createTenant({ slug: "studio", name: "Studio" });
    await cms.configureTenantPlugin(tenant.id, "webhooks", {
      enabled: true,
      settings: {
        endpoints: [
          {
            id: "hook-1",
            url: "https://hooks.example.com/cms",
            secret: "webhook-secret-16+",
            events: ["entry.published"],
            enabled: true,
          },
        ],
      },
    });

    await cms.createContentType(tenant.id, {
      slug: "landing-pages",
      name: "Landing Pages",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "seo", label: "SEO", type: "seo-meta", required: true },
        { key: "blocks", label: "Blocks", type: "page-blocks", required: true },
      ],
    });

    const entry = await cms.createEntry(tenant.id, "landing-pages", {
      status: "published",
      data: {
        title: "Welcome to Lubarchy",
        seo: { title: "" },
        blocks: [{ id: "b1", type: "hero", heading: "Hello" }],
      },
    });

    // SEO plugin auto-filled seo.title from title
    expect((entry.data.seo as { title: string }).title).toBe("Welcome to Lubarchy");

    // Webhooks retried once on 500 and succeeded on 2nd attempt
    const logs = dispatcher.getDeliveryLogs(tenant.id);
    expect(logs).toHaveLength(1);
    expect(logs[0]?.ok).toBe(true);
    expect(logs[0]?.attempts).toBe(2);
    expect(receivedHeaders[0]?.["X-Lubarchy-Event"]).toBe("entry.published");

    // Signature helper verification rejects wrong secret
    const sig = signWebhookPayload('{"ok":true}', "webhook-secret-16+", 12345);
    expect(verifyWebhookSignature('{"ok":true}', sig, "webhook-secret-16+")).toBe(true);
    expect(verifyWebhookSignature('{"ok":true}', sig, "wrong-secret-key-99")).toBe(false);
  });
});
