import { SetMetadata } from "@nestjs/common";

export const REQUIRED_PERMISSION = "lubarchy:required_permission";

export function RequirePermission(action: string) {
  return SetMetadata(REQUIRED_PERMISSION, action);
}
