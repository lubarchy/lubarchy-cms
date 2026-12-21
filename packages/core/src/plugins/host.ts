import type {
  AdminSlotDefinition,
  AdminSlotName,
  CustomFieldDefinition,
  HookContext,
  LifecycleHookName,
  PluginDefinition,
  PluginPermission,
} from "@lubarchy/plugin-sdk";

export class PluginRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PluginRegistryError";
  }
}

export class PluginHost {
  private readonly plugins = new Map<string, Readonly<PluginDefinition>>();
  private readonly fieldOwners = new Map<string, string>();
  private readonly permissionOwners = new Map<string, string>();

  register(plugin: Readonly<PluginDefinition>): this {
    if (this.plugins.has(plugin.id)) {
      throw new PluginRegistryError(`Plugin "${plugin.id}" is already registered`);
    }

    for (const field of plugin.fields ?? []) {
      const existingOwner = this.fieldOwners.get(field.type);
      if (existingOwner) {
        throw new PluginRegistryError(
          `Custom field "${field.type}" from "${plugin.id}" conflicts with plugin "${existingOwner}"`,
        );
      }
    }

    for (const perm of plugin.permissions ?? []) {
      const existingOwner = this.permissionOwners.get(perm.key);
      if (existingOwner) {
        throw new PluginRegistryError(
          `Permission "${perm.key}" from "${plugin.id}" conflicts with plugin "${existingOwner}"`,
        );
      }
    }

    this.plugins.set(plugin.id, plugin);
    for (const field of plugin.fields ?? []) {
      this.fieldOwners.set(field.type, plugin.id);
    }
    for (const perm of plugin.permissions ?? []) {
      this.permissionOwners.set(perm.key, plugin.id);
    }

    return this;
  }

  unregister(pluginId: string): boolean {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return false;

    for (const field of plugin.fields ?? []) {
      this.fieldOwners.delete(field.type);
    }
    for (const perm of plugin.permissions ?? []) {
      this.permissionOwners.delete(perm.key);
    }
    return this.plugins.delete(pluginId);
  }

  getPlugin(pluginId: string): Readonly<PluginDefinition> | undefined {
    return this.plugins.get(pluginId);
  }

  listPlugins(): readonly Readonly<PluginDefinition>[] {
    return Array.from(this.plugins.values());
  }

  getCustomFields(): readonly CustomFieldDefinition[] {
    return Array.from(this.plugins.values()).flatMap((p) => p.fields ?? []);
  }

  getAdminSlots(slot?: AdminSlotName): readonly AdminSlotDefinition[] {
    const all = Array.from(this.plugins.values()).flatMap((p) => p.adminSlots ?? []);
    const filtered = slot ? all.filter((item) => item.slot === slot) : all;
    return filtered.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  getPermissions(): readonly PluginPermission[] {
    return Array.from(this.plugins.values()).flatMap((p) => p.permissions ?? []);
  }

  async runHook<TPayload extends Record<string, unknown>>(
    hookName: LifecycleHookName,
    ctx: HookContext<TPayload>,
    enabledPluginIds?: ReadonlySet<string>,
  ): Promise<TPayload> {
    let currentPayload: TPayload = ctx.payload;

    for (const plugin of this.plugins.values()) {
      if (enabledPluginIds && !enabledPluginIds.has(plugin.id)) {
        continue;
      }
      const handler = plugin.hooks?.[hookName];
      if (!handler) continue;

      const nextPayload = await handler({
        tenantId: ctx.tenantId,
        actorId: ctx.actorId,
        contentTypeSlug: ctx.contentTypeSlug,
        payload: currentPayload,
      });

      if (nextPayload !== undefined) {
        currentPayload = nextPayload as TPayload;
      }
    }

    return currentPayload;
  }
}
