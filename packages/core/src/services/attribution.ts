import type { AuditActorType } from "../repositories/cms-repository.js";

/**
 * created_by, updated_by and uploaded_by are foreign keys to "user"."id", so only
 * a signed-in user can be stored there. API keys and the system actor (for
 * example the local-dev fallback or the scheduler) are recorded in the audit log
 * and passed to plugin hooks instead, and the column is left null.
 *
 * When actorType is omitted the id is treated as a user id, which keeps older
 * callers working.
 */
export function attributedUserId(
  actorId: string | null | undefined,
  actorType?: AuditActorType,
): string | null {
  if (!actorId) return null;
  if (actorType !== undefined && actorType !== "user") return null;
  return actorId;
}
