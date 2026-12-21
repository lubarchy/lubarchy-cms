import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  CoreUnauthorizedError,
  type AuditService,
  type CmsService,
  type RbacService,
  type SessionService,
} from "@lubarchy/core";
import type { FastifyRequest } from "fastify";
import { RequirePermission } from "../auth/require-permission.decorator.js";
import { TenantAuthGuard } from "../auth/tenant-auth.guard.js";
import { AUDIT_SERVICE, CMS_SERVICE, RBAC_SERVICE, SESSION_SERVICE } from "../cms/cms.module.js";
import { getPreviewSecret } from "../preview/preview-secret.js";

interface CreateTenantBody {
  slug: string;
  name: string;
  defaultLocale?: string;
  locales?: string[];
}

@Controller("tenants")
export class TenantsController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(RBAC_SERVICE) private readonly rbac: RbacService,
    @Inject(SESSION_SERVICE) private readonly sessions: SessionService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async resolveUser(req: FastifyRequest): Promise<{ id: string } | null> {
    const session = await this.sessions.verifySessionCookie(
      req.headers.cookie,
      getPreviewSecret(),
    );
    if (session) {
      return { id: session.userId };
    }

    if (process.env.NODE_ENV !== "production") {
      const userIdHeader = req.headers["x-user-id"];
      if (typeof userIdHeader === "string" && userIdHeader.trim().length > 0) {
        return { id: userIdHeader.trim() };
      }
    }

    if (process.env.NODE_ENV === "production" || process.env.RBAC_ENFORCE === "true") {
      throw new CoreUnauthorizedError("Authentication required");
    }

    return null;
  }

  @Get()
  async list(@Req() req: FastifyRequest) {
    const user = await this.resolveUser(req);
    const tenants = user
      ? await this.cms.listTenantsForUser(user.id)
      : await this.cms.listTenants();
    return { tenants };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: CreateTenantBody, @Req() req: FastifyRequest) {
    const user = await this.resolveUser(req);
    const tenant = await this.cms.createTenant(body);

    if (user) {
      await this.rbac.assignMemberRole(tenant.id, user.id, "owner");
    }

    await this.audit.record(tenant.id, {
      actorId: user ? user.id : "local-dev",
      actorType: user ? "user" : "system",
      action: "tenant.created",
      resourceType: "tenant",
      resourceId: tenant.slug,
    });

    return { tenant };
  }

  @Get(":tenantSlug")
  @UseGuards(TenantAuthGuard)
  @RequirePermission("content:read")
  async getBySlug(@Param("tenantSlug") tenantSlug: string) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    return { tenant };
  }
}
