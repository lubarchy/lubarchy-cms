import { CoreValidationError } from "../errors.js";
import type { ContentStatus } from "../repositories/cms-repository.js";

export const ALLOWED_STATUS_TRANSITIONS: Record<ContentStatus, readonly ContentStatus[]> = {
  draft: ["draft", "in_review", "scheduled", "published", "archived"],
  in_review: ["draft", "in_review", "scheduled", "published", "archived"],
  scheduled: ["draft", "in_review", "scheduled", "published", "archived"],
  published: ["draft", "in_review", "published", "archived"],
  archived: ["draft", "archived"],
};

export function assertValidWorkflowTransition(
  from: ContentStatus | null,
  to: ContentStatus,
  scheduledAt: Date | null,
  now: Date = new Date(),
): void {
  if (from !== null && !ALLOWED_STATUS_TRANSITIONS[from].includes(to)) {
    throw new CoreValidationError(`Invalid workflow transition from "${from}" to "${to}"`);
  }

  if (to === "scheduled") {
    if (
      !(scheduledAt instanceof Date) ||
      Number.isNaN(scheduledAt.getTime()) ||
      scheduledAt.getTime() <= now.getTime()
    ) {
      throw new CoreValidationError("Scheduled status requires a future scheduledAt timestamp");
    }
  }
}
