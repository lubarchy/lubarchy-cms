import { Module } from "@nestjs/common";
import { pageBuilderPlugin, seoPlugin } from "@lubarchy/core";
import { ApiKeysController } from "./api-keys/api-keys.controller.js";
import { AuditController } from "./audit/audit.controller.js";
import { CmsModule } from "./cms/cms.module.js";
import { ContentTypesController } from "./content-types/content-types.controller.js";
import { DeliveryController } from "./delivery/delivery.controller.js";
import { DxController } from "./dx/dx.controller.js";
import { EntriesController } from "./entries/entries.controller.js";
import { HealthController } from "./health/health.controller.js";
import { MediaController } from "./media/media.controller.js";
import { PluginsController } from "./plugins/plugins.controller.js";
import { PluginsModule } from "./plugins/plugins.module.js";
import { TenantPluginsController } from "./plugins/tenant-plugins.controller.js";
import { PreviewController } from "./preview/preview.controller.js";
import { RbacController } from "./rbac/rbac.controller.js";
import { SchedulerController } from "./scheduler/scheduler.controller.js";
import { TenantsController } from "./tenants/tenants.controller.js";

@Module({
  imports: [PluginsModule.register([seoPlugin, pageBuilderPlugin]), CmsModule.register()],
  controllers: [
    HealthController,
    PluginsController,
    TenantsController,
    ContentTypesController,
    EntriesController,
    TenantPluginsController,
    PreviewController,
    SchedulerController,
    MediaController,
    ApiKeysController,
    DeliveryController,
    DxController,
    AuditController,
    RbacController,
  ],
})
export class AppModule {}
