import { describe, expect, it } from "vitest";
import { z } from "zod";
import { definePlugin } from "@lubarchy/plugin-sdk";
import { PluginHost, PluginRegistryError } from "./host";

describe("PluginHost", () => {
  it("registers plugins, collects slots/fields/permissions, and unregisters cleanly", () => {
    const host = new PluginHost();
    const seoPlugin = definePlugin({
      id: "seo",
      name: "SEO",
      version: "0.1.0",
      fields: [{ type: "seo-meta", label: "SEO Meta", schema: z.object({ title: z.string() }) }],
      adminSlots: [{ slot: "entry.sidebar", id: "seo-panel", label: "SEO", order: 10 }],
      permissions: [{ key: "plugin:seo:manage", description: "Manage SEO settings" }],
    });

    host.register(seoPlugin);

    expect(host.listPlugins()).toHaveLength(1);
    expect(host.getCustomFields()).toHaveLength(1);
    expect(host.getAdminSlots("entry.sidebar")).toHaveLength(1);
    expect(host.getPermissions()).toHaveLength(1);

    expect(host.unregister("seo")).toBe(true);
    expect(host.listPlugins()).toHaveLength(0);
    expect(host.getCustomFields()).toHaveLength(0);
  });

  it("rejects duplicate plugin ids and conflicting field types", () => {
    const host = new PluginHost();
    host.register(
      definePlugin({
        id: "alpha",
        name: "Alpha",
        version: "1.0.0",
        fields: [{ type: "color", label: "Color", schema: z.string() }],
      }),
    );

    expect(() =>
      host.register(definePlugin({ id: "alpha", name: "Dup", version: "1.0.0" })),
    ).toThrow(PluginRegistryError);

    expect(() =>
      host.register(
        definePlugin({
          id: "beta",
          name: "Beta",
          version: "1.0.0",
          fields: [{ type: "color", label: "Color 2", schema: z.string() }],
        }),
      ),
    ).toThrow(PluginRegistryError);
  });

  it("chains lifecycle hooks and respects tenant-enabled plugin filters", async () => {
    const host = new PluginHost();

    host.register(
      definePlugin({
        id: "slugify",
        name: "Slugify",
        version: "1.0.0",
        hooks: {
          beforeCreate: ({ payload }) => ({
            ...payload,
            slug: String(payload.title ?? "").toLowerCase().replaceAll(" ", "-"),
          }),
        },
      }),
    );

    host.register(
      definePlugin({
        id: "watermark",
        name: "Watermark",
        version: "1.0.0",
        hooks: {
          beforeCreate: ({ payload }) => ({
            ...payload,
            watermarked: true,
          }),
        },
      }),
    );

    const allResult = await host.runHook("beforeCreate", {
      tenantId: "tenant-1",
      actorId: "user-1",
      contentTypeSlug: "articles",
      payload: { title: "Hello World" },
    });
    expect(allResult).toEqual({
      title: "Hello World",
      slug: "hello-world",
      watermarked: true,
    });

    const filteredResult = await host.runHook(
      "beforeCreate",
      {
        tenantId: "tenant-2",
        actorId: "user-1",
        contentTypeSlug: "articles",
        payload: { title: "Hello World" },
      },
      new Set(["slugify"]),
    );
    expect(filteredResult).toEqual({
      title: "Hello World",
      slug: "hello-world",
    });
  });
});
