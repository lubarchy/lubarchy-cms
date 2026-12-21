import { extractAndVerifyBetterAuthSessionToken } from "../auth/better-auth-session.js";
import { CoreUnauthorizedError } from "../errors.js";
import type { AuthSessionRecord, CmsRepository } from "../repositories/cms-repository.js";

export class SessionService {
  constructor(private readonly repo: CmsRepository) {}

  async verifySessionCookie(
    cookieHeader: string | undefined,
    secret: string,
    now: Date = new Date(),
  ): Promise<AuthSessionRecord | null> {
    const rawToken = extractAndVerifyBetterAuthSessionToken(cookieHeader, secret);
    if (rawToken === null) {
      return null;
    }

    const session = await this.repo.getAuthSessionByToken(rawToken);
    if (!session) {
      throw new CoreUnauthorizedError("Session not found");
    }

    if (session.expiresAt.getTime() <= now.getTime()) {
      throw new CoreUnauthorizedError("Session expired");
    }

    return session;
  }
}
