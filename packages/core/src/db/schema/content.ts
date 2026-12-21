import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { tenants } from "./tenancy.js";

export const contentTypeKindEnum = pgEnum("content_type_kind", ["collection", "singleton"]);

export const contentStatusEnum = pgEnum("content_status", [
  "draft",
  "in_review",
  "published",
  "scheduled",
  "archived",
]);

export interface FieldSchemaConfig {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  localized?: boolean;
  options?: Record<string, unknown>;
}

export const contentTypes = pgTable(
  "content_types",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    kind: contentTypeKindEnum("kind").notNull().default("collection"),
    fields: jsonb("fields").$type<FieldSchemaConfig[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("content_types_tenant_slug_idx").on(table.tenantId, table.slug)],
);

export const contentEntries = pgTable(
  "content_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    contentTypeId: uuid("content_type_id")
      .notNull()
      .references(() => contentTypes.id, { onDelete: "cascade" }),
    translationGroupId: uuid("translation_group_id").defaultRandom().notNull(),
    locale: text("locale").notNull().default("ar"),
    status: contentStatusEnum("status").notNull().default("draft"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    version: integer("version").notNull().default(1),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("content_entries_translation_locale_idx").on(
      table.tenantId,
      table.contentTypeId,
      table.translationGroupId,
      table.locale,
    ),
    index("content_entries_tenant_type_status_idx").on(
      table.tenantId,
      table.contentTypeId,
      table.status,
    ),
    index("content_entries_data_gin_idx").using("gin", table.data),
  ],
);

export const contentEntryVersions = pgTable(
  "content_entry_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => contentEntries.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: contentStatusEnum("status").notNull(),
    locale: text("locale").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("content_entry_versions_entry_version_idx").on(
      table.tenantId,
      table.entryId,
      table.version,
    ),
  ],
);
