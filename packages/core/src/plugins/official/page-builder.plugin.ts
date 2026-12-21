import { definePlugin, z } from "@lubarchy/plugin-sdk";

export const PageBlockSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1),
    type: z.literal("hero"),
    heading: z.string().min(1),
    subheading: z.string().optional(),
    ctaLabel: z.string().optional(),
    ctaHref: z.string().optional(),
    backgroundMediaId: z.string().optional(),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("richtext"),
    content: z.union([z.string(), z.record(z.unknown())]),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("features"),
    heading: z.string().optional(),
    items: z
      .array(
        z.object({
          title: z.string().min(1),
          description: z.string().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("cta"),
    heading: z.string().min(1),
    buttonLabel: z.string().min(1),
    href: z.string().min(1),
  }),
  z.object({
    id: z.string().min(1),
    type: z.literal("media-gallery"),
    mediaIds: z.array(z.string().min(1)).min(1),
  }),
]);

export const PageBlocksFieldSchema = z.array(PageBlockSchema);

export const pageBuilderPlugin = definePlugin({
  id: "page-builder",
  name: "Page & Block Builder",
  version: "0.1.0",
  description: "Composable page block schemas (hero, richtext, features, cta, media-gallery).",
  fields: [
    {
      type: "page-blocks",
      label: "Page Blocks",
      schema: PageBlocksFieldSchema,
      defaultValue: [],
    },
  ],
  adminSlots: [
    {
      slot: "entry.sidebar",
      id: "page-blocks-outline",
      label: "Page Outline",
      order: 30,
    },
  ],
  permissions: [
    {
      key: "plugin:page-builder:edit",
      description: "Edit page builder block layouts",
    },
  ],
});
