import { Controller, Get, Inject, Param, Req } from "@nestjs/common";
import type { ApiKeyService, CmsService, DeliveryService } from "@lubarchy/core";
import type { FastifyRequest } from "fastify";
import { API_KEY_SERVICE, CMS_SERVICE, DELIVERY_SERVICE } from "../cms/cms.module.js";

function extractApiKey(req: FastifyRequest): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const xApiKey = req.headers["x-api-key"];
  if (typeof xApiKey === "string") {
    return xApiKey.trim();
  }
  return null;
}

function parseCsvParam(value: unknown): string[] | undefined {
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseOptionalInt(value: unknown): number | undefined {
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  const num = Number(value);
  return Number.isInteger(num) ? num : undefined;
}

@Controller("delivery/:tenantSlug")
export class DeliveryController {
  constructor(
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(API_KEY_SERVICE) private readonly apiKeys: ApiKeyService,
    @Inject(DELIVERY_SERVICE) private readonly delivery: DeliveryService,
  ) {}

  @Get(":contentTypeSlug")
  async listPublished(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Req() req: FastifyRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.apiKeys.authenticateKey(
      extractApiKey(req),
      tenant.id,
      "delivery:read",
      contentTypeSlug,
    );

    const query = (req.query ?? {}) as Record<string, unknown>;
    const filters: Record<string, string> = {};
    for (const [key, value] of Object.entries(query)) {
      const match = /^filter\[([^\]]+)\]$/.exec(key);
      if (match?.[1] && typeof value === "string") {
        filters[match[1]] = value;
      }
    }

    return this.delivery.listPublished(tenant.id, contentTypeSlug, {
      locale: typeof query.locale === "string" ? query.locale : undefined,
      fallback: query.fallback === "true",
      filters: Object.keys(filters).length > 0 ? filters : undefined,
      sort: typeof query.sort === "string" ? query.sort : undefined,
      fields: parseCsvParam(query.fields),
      populate: parseCsvParam(query.populate),
      limit: parseOptionalInt(query.limit),
      offset: parseOptionalInt(query.offset),
    });
  }

  @Get(":contentTypeSlug/:entryId")
  async getPublished(
    @Param("tenantSlug") tenantSlug: string,
    @Param("contentTypeSlug") contentTypeSlug: string,
    @Param("entryId") entryId: string,
    @Req() req: FastifyRequest,
  ) {
    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    await this.apiKeys.authenticateKey(
      extractApiKey(req),
      tenant.id,
      "delivery:read",
      contentTypeSlug,
    );

    const query = (req.query ?? {}) as Record<string, unknown>;
    const data = await this.delivery.getPublishedById(tenant.id, contentTypeSlug, entryId, {
      fields: parseCsvParam(query.fields),
      populate: parseCsvParam(query.populate),
    });
    return { data };
  }
}
