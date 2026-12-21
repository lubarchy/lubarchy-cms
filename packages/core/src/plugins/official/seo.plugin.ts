import { definePlugin, z } from "@lubarchy/plugin-sdk";

export const SeoMetaFieldSchema = z.object({
  title: z.string().min(1).max(70),
  description: z.string().max(160).optional(),
  canonicalUrl: z.string().url().optional(),
  ogImage: z.string().min(1).optional(),
  noIndex: z.boolean().optional(),
});

export const SeoRedirectFieldSchema = z.object({
  fromPath: z.string().startsWith("/"),
  toPath: z.string().min(1),
  statusCode: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
});

export const SeoPluginSettingsSchema = z.object({
  titleSuffix: z.string().max(40).optional(),
  defaultNoIndex: z.boolean().optional(),
});

function enrichSeoTitle(payload: Record<string, unknown>): Record<string, unknown> {
  if (!payload.seo || typeof payload.seo !== "object" || Array.isArray(payload.seo)) {
    return payload;
  }
  const seo = payload.seo as Record<string, unknown>;
  if (typeof seo.title === "string" && seo.title.trim().length > 0) {
    return payload;
  }
  if (typeof payload.title === "string" && payload.title.trim().length > 0) {
    return {
      ...payload,
      seo: {
        ...seo,
        title: payload.title.trim().slice(0, 70),
      },
    };
  }
  return payload;
}

export const seoPlugin = definePlugin({
  id: "seo",
  name: "SEO Suite",
  version: "0.1.0",
  description: "Meta tags, OpenGraph metadata, and URL redirect fields with auto title fill.",
  settingsSchema: SeoPluginSettingsSchema,
  fields: [
    {
      type: "seo-meta",
      label: "SEO Meta",
      schema: SeoMetaFieldSchema,
    },
    {
      type: "seo-redirect",
      label: "SEO Redirect",
      schema: SeoRedirectFieldSchema,
    },
  ],
  adminSlots: [
    {
      slot: "entry.sidebar",
      id: "seo-preview",
      label: "SEO Preview",
      order: 10,
    },
    {
      slot: "settings.tab",
      id: "seo-settings",
      label: "SEO",
      order: 20,
    },
  ],
  permissions: [
    {
      key: "plugin:seo:manage",
      description: "Manage SEO metadata and redirects",
    },
  ],
  hooks: {
    beforeCreate: ({ payload }) => enrichSeoTitle(payload),
    beforeUpdate: ({ payload }) => enrichSeoTitle(payload),
  },
});
