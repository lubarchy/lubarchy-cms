import { Controller, Get, Inject } from "@nestjs/common";
import type { PluginHost } from "@lubarchy/core";
import { PLUGIN_HOST } from "../plugins/plugins.module.js";

@Controller("health")
export class HealthController {
  constructor(@Inject(PLUGIN_HOST) private readonly host: PluginHost) {}

  @Get()
  getHealth() {
    return {
      name: "lubarchy-cms-api",
      engine: "nestjs-fastify",
      status: "ok",
      mode: "headless-multi-tenant",
      pluginsCount: this.host.listPlugins().length,
    };
  }
}
