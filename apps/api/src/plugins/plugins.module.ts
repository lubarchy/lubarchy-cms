import { Global, Module, type DynamicModule } from "@nestjs/common";
import { PluginHost } from "@lubarchy/core";
import type { PluginDefinition } from "@lubarchy/plugin-sdk";

export const PLUGIN_HOST = Symbol("PLUGIN_HOST");

@Global()
@Module({})
export class PluginsModule {
  static register(plugins: readonly Readonly<PluginDefinition>[] = []): DynamicModule {
    const host = new PluginHost();
    for (const plugin of plugins) {
      host.register(plugin);
    }

    return {
      module: PluginsModule,
      providers: [
        {
          provide: PLUGIN_HOST,
          useValue: host,
        },
      ],
      exports: [PLUGIN_HOST],
    };
  }
}
