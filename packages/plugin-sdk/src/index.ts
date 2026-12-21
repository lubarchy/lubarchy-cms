import { z } from "zod";

export { z };

export const PluginIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,62}$/, "Plugin id must be lowercase alphanumeric/hyphens (2-63 chars)");

export const SemverSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/, "Plugin version must be valid semver (e.g. 0.1.0)");

export const LIFECYCLE_HOOK_NAMES = [
  "beforeCreate",
  "afterCreate",
  "beforeUpdate",
  "afterUpdate",
  "beforePublish",
  "afterPublish",
  "beforeDelete",
  "afterDelete",
] as const;

export type LifecycleHookName = (typeof LIFECYCLE_HOOK_NAMES)[number];

export interface HookContext<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  readonly tenantId: string;
  readonly actorId: string | null;
  readonly contentTypeSlug: string;
  readonly payload: TPayload;
}

export type HookHandler<TPayload extends Record<string, unknown> = Record<string, unknown>> = (
  ctx: HookContext<TPayload>,
) => Promise<TPayload | void> | TPayload | void;

export interface CustomFieldDefinition {
  readonly type: string;
  readonly label: string;
  readonly schema: z.ZodTypeAny;
  readonly defaultValue?: unknown;
}

export type AdminSlotName =
  | "sidebar.nav"
  | "dashboard.widget"
  | "entry.sidebar"
  | "settings.tab";

export interface AdminSlotDefinition {
  readonly slot: AdminSlotName;
  readonly id: string;
  readonly label: string;
  readonly path?: string;
  readonly order?: number;
}

export interface PluginPermission {
  readonly key: string;
  readonly description: string;
}

export interface PluginDefinition {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly settingsSchema?: z.ZodTypeAny;
  readonly hooks?: Partial<Record<LifecycleHookName, HookHandler>>;
  readonly fields?: readonly CustomFieldDefinition[];
  readonly adminSlots?: readonly AdminSlotDefinition[];
  readonly permissions?: readonly PluginPermission[];
}

const PluginMetaSchema = z.object({
  id: PluginIdSchema,
  name: z.string().min(1, "Plugin name is required"),
  version: SemverSchema,
});

export function definePlugin(definition: PluginDefinition): Readonly<PluginDefinition> {
  PluginMetaSchema.parse({
    id: definition.id,
    name: definition.name,
    version: definition.version,
  });

  return Object.freeze({ ...definition });
}
