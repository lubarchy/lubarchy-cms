import { Controller, Get, Header, Inject, Param } from "@nestjs/common";
import {
  generateTenantOpenApiSpec,
  generateTenantTypeScriptTypes,
  type CmsService,
} from "@lubarchy/core";
import { CMS_SERVICE } from "../cms/cms.module.js";

@Controller("tenants/:tenantSlug/dx")
export class DxController {
  constructor(@Inject(CMS_SERVICE) private readonly cms: CmsService) {}

  @Get("openapi.json")
  async getOpenApi(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentTypes = await this.cms.listContentTypes(tenant.id);
    const serverUrl = process.env.API_PUBLIC_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`;
    return generateTenantOpenApiSpec(tenant, contentTypes, serverUrl);
  }

  @Get("types.ts")
  @Header("Content-Type", "text/plain; charset=utf-8")
  async getTypes(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    const contentTypes = await this.cms.listContentTypes(tenant.id);
    return generateTenantTypeScriptTypes(tenant, contentTypes);
  }
}
