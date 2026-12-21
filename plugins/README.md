# Lubarchy CMS Plugins

First-party and custom plugins built against `@lubarchy/plugin-sdk` (`definePlugin`).

## Official Built-in Plugins (in `@lubarchy/core`)

1. **`seo`** (`seo.plugin.ts`) — Adds `seo-meta` and `seo-redirect` custom field types, `entry.sidebar` / `settings.tab` admin slots, and auto-fills missing `seo.title` from `title` on create/update.
2. **`page-builder`** (`page-builder.plugin.ts`) — Adds the `page-blocks` discriminated-union field type (`hero`, `richtext`, `features`, `cta`, `media-gallery`).
3. **`webhooks`** (`webhooks.plugin.ts`) — Adds HMAC-SHA256 signed webhooks (`t=...,v1=...`) with exponential backoff retries, delivery logs, and `afterCreate` / `afterUpdate` / `afterPublish` / `afterDelete` hooks.

## Authoring a Custom Plugin

```ts
import { definePlugin, z } from "@lubarchy/plugin-sdk";

export const myPlugin = definePlugin({
  id: "my-plugin",
  name: "My Plugin",
  version: "0.1.0",
  fields: [{ type: "color-hex", label: "Hex Color", schema: z.string().regex(/^#[0-9a-f]{6}$/i) }],
  hooks: {
    beforeCreate: ({ payload }) => payload,
  },
});
```

Register your plugin via `PluginsModule.register([...])` in `apps/api/src/app.module.ts`.
