import { Body, Controller, HttpCode, Inject, Post } from "@nestjs/common";
import { CoreValidationError, type CmsService } from "@lubarchy/core";
import { CMS_SERVICE } from "../cms/cms.module.js";

interface PublishDueBody {
  now?: string;
}

@Controller("scheduler")
export class SchedulerController {
  constructor(@Inject(CMS_SERVICE) private readonly cms: CmsService) {}

  @Post("publish-due")
  @HttpCode(200)
  async publishDue(@Body() body?: PublishDueBody) {
    let now = new Date();
    if (body?.now !== undefined) {
      now = new Date(body.now);
      if (Number.isNaN(now.getTime())) {
        throw new CoreValidationError('Field "now" must be a valid ISO timestamp');
      }
    }
    return this.cms.publishDueScheduledEntries(now);
  }
}
