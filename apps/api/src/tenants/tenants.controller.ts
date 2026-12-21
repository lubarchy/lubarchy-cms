import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { CmsService } from "@lubarchy/core";
import { CMS_SERVICE } from "../cms/cms.module.js";

interface CreateTenantBody {
  slug: string;
  name: string;
  defaultLocale?: string;
  locales?: string[];
}

@Controller("tenants")
export class TenantsController {
  constructor(@Inject(CMS_SERVICE) private readonly cms: CmsService) {}

  @Get()
  async list() {
    const tenants = await this.cms.listTenants();
    return { tenants };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: CreateTenantBody) {
    const tenant = await this.cms.createTenant(body);
    return { tenant };
  }

  @Get(":tenantSlug")
  async getBySlug(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return { tenant };
  }
}
