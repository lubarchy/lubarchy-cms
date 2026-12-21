import { createHash, timingSafeEqual } from "node:crypto";
import { Body, Controller, HttpCode, Inject, Post, Req } from "@nestjs/common";
import { CoreUnauthorizedError, CoreValidationError, type CmsService } from "@lubarchy/core";
import type { FastifyRequest } from "fastify";
import { CMS_SERVICE } from "../cms/cms.module.js";

interface PublishDueBody {
  now?: string;
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function extractSchedulerSecret(req: FastifyRequest): string | null {
  const header = req.headers["x-scheduler-secret"];
  if (typeof header === "string" && header.trim().length > 0) {
    return header.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

@Controller("scheduler")
export class SchedulerController {
  constructor(@Inject(CMS_SERVICE) private readonly cms: CmsService) {}

  @Post("publish-due")
  @HttpCode(200)
  async publishDue(@Body() body: PublishDueBody | undefined, @Req() req: FastifyRequest) {
    const expected = process.env.SCHEDULER_SECRET;
    if (expected && expected.length > 0) {
      const provided = extractSchedulerSecret(req);
      if (!provided || !timingSafeEqual(sha256(expected), sha256(provided))) {
        throw new CoreUnauthorizedError("Invalid scheduler secret");
      }
    } else if (process.env.NODE_ENV === "production" || process.env.RBAC_ENFORCE === "true") {
      throw new CoreUnauthorizedError("SCHEDULER_SECRET is not configured");
    }

    let now = new Date();
    if (process.env.NODE_ENV !== "production" && body?.now !== undefined) {
      now = new Date(body.now);
      if (Number.isNaN(now.getTime())) {
        throw new CoreValidationError('Field "now" must be a valid ISO timestamp');
      }
    }
    return this.cms.publishDueScheduledEntries(now);
  }
}
