# Lubarchy CMS

[![CI](https://github.com/lubarchy/lubarchy-cms/actions/workflows/ci.yml/badge.svg)](https://github.com/lubarchy/lubarchy-cms/actions/workflows/ci.yml)

Plugin-first, multi-tenant **Headless CMS** built from scratch with **NestJS + Fastify**, **Next.js 15**, **PostgreSQL + Drizzle ORM**, and **Better Auth**.

## Architecture

| Workspace | Responsibility |
| --- | --- |
| `apps/api` | Standalone **NestJS 11 + Fastify** API server (CRUD, Delivery API, Media DAM, RBAC, Audit Logs, Preview, Scheduler, OpenAPI/TS DX) |
| `apps/cms` | **Next.js 15 (App Router)** Admin Studio (RTL Arabic UI) + Better Auth handlers (`/api/auth/*`) + Live Preview (`/preview`) |
| `packages/core` | Framework-agnostic CMS engine, Drizzle schema & migrations (`15` tables), repositories, services, and official plugins |
| `packages/plugin-sdk` | Stable plugin contract (`definePlugin`, Zod re-export, hooks, custom fields, admin slots, permissions) |
| `plugins/` | Directory guide for authoring first-party and custom plugins |

## Features

- **Multi-tenant Core:** Complete data isolation per tenant/workspace (`content_types`, `content_entries`, `media_assets`, `api_keys`, `tenant_plugins`, `custom_roles`, `audit_logs`).
- **Dynamic Schema Engine:** Collections & Singletons with 10 built-in field types (`text`, `richtext`, `number`, `boolean`, `date`, `enum`, `slug`, `media`, `json`, `relation`) + plugin custom fields compiled to strict Zod schemas.
- **Editorial Workflow & Versioning:** `draft → in_review → scheduled → published → archived` state machine, scheduler endpoint (`POST /api/v1/scheduler/publish-due`), immutable version snapshots, key-order-independent diffing, and non-destructive rollback.
- **Localization (i18n) & Live Preview:** Linked `translationGroupId`, fallback locale resolution, and HMAC-SHA256 signed preview tokens.
- **Media Library (DAM):** Zero-dependency AWS SigV4 presigned `PUT`/`GET` URLs compatible with S3, Cloudflare R2, and MinIO, MIME allowlist, folders, tags, focal points, and content usage tracking that blocks deletion of referenced assets (`409 CONFLICT` unless `?force=true`).
- **Delivery API & DX:** Published-only `/api/v1/delivery/:tenantSlug/:contentTypeSlug` protected by scoped SHA-256 hashed API keys (`lbcms_...`), filtering, sorting, field projection, published-only relation population, OpenAPI `3.1.0` spec (`/dx/openapi.json`), and TypeScript interface generation (`/dx/types.ts`).
- **Official SDK Plugins:** Built-in `seo`, `page-builder`, and `webhooks` (HMAC-signed `t=...,v1=...` with exponential backoff retry & delivery logs).
- **Enterprise Security:** Verified Better Auth session cookies, scoped API keys, granular RBAC (`owner`, `admin`, `editor`, `author`, `viewer` + custom roles + content-type/locale scopes), and append-only audit logs.

## Local Quickstart

```bash
# 1. Start PostgreSQL and MinIO
docker compose up -d

# 2. Configure environment variables
cp .env.example .env

# 3. Install dependencies and run migrations
pnpm install
pnpm db:migrate

# 4. Run the API (port 4000) and Admin Studio (port 3000)
pnpm dev:api
pnpm dev:cms
```

> Without `DATABASE_URL` in non-production environments, `apps/api` falls back to `InMemoryCmsRepository` for quick local exploration and testing.

## Testing

```bash
pnpm test        # unit and API tests (in-memory repository)
TEST_DATABASE_URL="postgres://lubarchy:lubarchy_dev@localhost:5432/lubarchy_cms_test" pnpm test:pg
TEST_S3_ENDPOINT="http://127.0.0.1:9000" pnpm test:s3
```

`pnpm test:pg` runs the migrations and the repository tests against a real Postgres. It empties every table in that database before each test, so point it at a throwaway database, never at real data. Without `TEST_DATABASE_URL` those tests are skipped. `pnpm test:s3` verifies AWS SigV4 presigned `PUT`/`GET` round-trips against a live S3-compatible server (e.g. MinIO) and skips when `TEST_S3_ENDPOINT` is unset.

## Self-Hosting with Docker

```bash
cp .env.example .env
# Fill in strong values for POSTGRES_PASSWORD, BETTER_AUTH_SECRET,
# SCHEDULER_SECRET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.
docker compose -f docker-compose.prod.yml up -d --build
```

- `apps/api/Dockerfile` runs `node packages/core/dist/db/migrate.js` automatically before starting the NestJS + Fastify server on port `4000` with `NODE_ENV=production` and `RBAC_ENFORCE=true`.
- `apps/cms/Dockerfile` builds Next.js in `standalone` mode and serves the Admin Studio on port `3000`.

## Authoring a Plugin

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

Register plugins via `PluginsModule.register([...])` in `apps/api/src/app.module.ts`.

## Environment Variables

See [`.env.example`](./.env.example):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Secret (32+ chars) for Better Auth sessions & preview tokens |
| `BETTER_AUTH_URL` | Public URL of `apps/cms` (e.g. `http://localhost:3000`) |
| `SCHEDULER_SECRET` | Secret required by `POST /api/v1/scheduler/publish-due` (`x-scheduler-secret` or `Bearer`) |
| `API_PORT` | Port for `apps/api` (default `4000`) |
| `ADMIN_ORIGIN` | Allowed CORS origin for `apps/cms` |
| `NEXT_PUBLIC_API_URL` | Base URL used by the Admin Studio browser client |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | S3-compatible object storage (R2 / MinIO / AWS S3) |
| `RBAC_ENFORCE` | Set to `true` to require auth headers/cookies even outside `NODE_ENV=production` |

## Production Security Note

In `NODE_ENV=production`, `TenantAuthGuard` strictly requires either a scoped API key (`Authorization: Bearer lbcms_...` / `x-api-key`) or a verified Better Auth session cookie stored in PostgreSQL; the dev-only `x-user-id` header shortcut is completely disabled in production.

## License

[MIT](./LICENSE) © 2026 Lubarchy
