import { Controller, Get, Inject } from "@nestjs/common";
import type { PluginHost } from "@lubarchy/core";
import { PLUGIN_HOST } from "./plugins.module.js";

@Controller("plugins")
export class PluginsController {
  constructor(@Inject(PLUGIN_HOST) private readonly host: PluginHost) {}

  @Get()
  list() {
    return {
      plugins: this.host.listPlugins().map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description ?? null,
      })),
      customFields: this.host.getCustomFields().map((field) => ({
        type: field.type,
        label: field.label,
      })),
      adminSlots: this.host.getAdminSlots(),
      permissions: this.host.getPermissions(),
    };
  }
}
