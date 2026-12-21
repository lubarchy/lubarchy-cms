import { Controller, Get, Inject, Query } from "@nestjs/common";
import { CoreValidationError, type CmsService } from "@lubarchy/core";
import { CMS_SERVICE } from "../cms/cms.module.js";
import { getPreviewSecret } from "./preview-secret.js";

@Controller("preview")
export class PreviewController {
  constructor(@Inject(CMS_SERVICE) private readonly cms: CmsService) {}

  @Get()
  async resolve(@Query("token") token?: string) {
    if (!token || token.trim().length === 0) {
      throw new CoreValidationError('Query parameter "token" is required');
    }
    return this.cms.resolvePreviewToken(token, getPreviewSecret());
  }
}
