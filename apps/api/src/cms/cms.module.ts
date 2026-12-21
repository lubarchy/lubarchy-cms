import { Global, Inject, Module, type DynamicModule, type OnModuleInit } from "@nestjs/common";
import {
  ApiKeyService,
  AuditService,
  CmsService,
  DeliveryService,
  DrizzleCmsRepository,
  InMemoryCmsRepository,
  MediaService,
  RbacService,
  SessionService,
  WebhookDispatcher,
  createWebhooksPlugin,
  getDb,
  type CmsRepository,
  type PluginHost,
} from "@lubarchy/core";
import { TenantAuthGuard } from "../auth/tenant-auth.guard.js";
import { PLUGIN_HOST } from "../plugins/plugins.module.js";

export const CMS_REPOSITORY = Symbol("CMS_REPOSITORY");
export const CMS_SERVICE = Symbol("CMS_SERVICE");
export const MEDIA_SERVICE = Symbol("MEDIA_SERVICE");
export const API_KEY_SERVICE = Symbol("API_KEY_SERVICE");
export const DELIVERY_SERVICE = Symbol("DELIVERY_SERVICE");
export const WEBHOOK_DISPATCHER = Symbol("WEBHOOK_DISPATCHER");
export const RBAC_SERVICE = Symbol("RBAC_SERVICE");
export const AUDIT_SERVICE = Symbol("AUDIT_SERVICE");
export const SESSION_SERVICE = Symbol("SESSION_SERVICE");

function createDefaultRepository(): CmsRepository {
  if (process.env.DATABASE_URL) {
    return new DrizzleCmsRepository(getDb());
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL is required in production");
  }
  return new InMemoryCmsRepository();
}

@Global()
@Module({})
export class CmsModule implements OnModuleInit {
  constructor(
    @Inject(PLUGIN_HOST) private readonly pluginHost: PluginHost,
    @Inject(CMS_REPOSITORY) private readonly repo: CmsRepository,
    @Inject(WEBHOOK_DISPATCHER) private readonly dispatcher: WebhookDispatcher,
  ) {}

  onModuleInit(): void {
    if (!this.pluginHost.getPlugin("webhooks")) {
      this.pluginHost.register(
        createWebhooksPlugin({
          dispatcher: this.dispatcher,
          getSettings: async (tenantId) => {
            const rows = await this.repo.listTenantPlugins(tenantId);
            const record = rows.find((row) => row.pluginId === "webhooks");
            return record?.settings ?? {};
          },
        }),
      );
    }
  }

  static register(options?: {
    repository?: CmsRepository;
    webhookDispatcher?: WebhookDispatcher;
  }): DynamicModule {
    return {
      module: CmsModule,
      providers: [
        {
          provide: CMS_REPOSITORY,
          useFactory: () => options?.repository ?? createDefaultRepository(),
        },
        {
          provide: CMS_SERVICE,
          useFactory: (repo: CmsRepository, host: PluginHost) => new CmsService(repo, host),
          inject: [CMS_REPOSITORY, PLUGIN_HOST],
        },
        {
          provide: MEDIA_SERVICE,
          useFactory: (repo: CmsRepository) => new MediaService(repo),
          inject: [CMS_REPOSITORY],
        },
        {
          provide: API_KEY_SERVICE,
          useFactory: (repo: CmsRepository) => new ApiKeyService(repo),
          inject: [CMS_REPOSITORY],
        },
        {
          provide: DELIVERY_SERVICE,
          useFactory: (repo: CmsRepository, cms: CmsService) => new DeliveryService(repo, cms),
          inject: [CMS_REPOSITORY, CMS_SERVICE],
        },
        {
          provide: WEBHOOK_DISPATCHER,
          useFactory: () => options?.webhookDispatcher ?? new WebhookDispatcher(),
        },
        {
          provide: RBAC_SERVICE,
          useFactory: (repo: CmsRepository, host: PluginHost) => new RbacService(repo, host),
          inject: [CMS_REPOSITORY, PLUGIN_HOST],
        },
        {
          provide: AUDIT_SERVICE,
          useFactory: (repo: CmsRepository) => new AuditService(repo),
          inject: [CMS_REPOSITORY],
        },
        {
          provide: SESSION_SERVICE,
          useFactory: (repo: CmsRepository) => new SessionService(repo),
          inject: [CMS_REPOSITORY],
        },
        TenantAuthGuard,
      ],
      exports: [
        CMS_REPOSITORY,
        CMS_SERVICE,
        MEDIA_SERVICE,
        API_KEY_SERVICE,
        DELIVERY_SERVICE,
        WEBHOOK_DISPATCHER,
        RBAC_SERVICE,
        AUDIT_SERVICE,
        SESSION_SERVICE,
        TenantAuthGuard,
      ],
    };
  }
}
