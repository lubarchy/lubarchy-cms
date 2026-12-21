import { describe, expect, it } from "vitest";
import { CoreUnauthorizedError } from "../errors.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { SessionService } from "../services/session-service.js";
import {
  extractAndVerifyBetterAuthSessionToken,
  signBetterAuthCookieValue,
} from "./better-auth-session.js";

const SECRET = "better-auth-test-secret-32-chars!";

describe("better-auth-session & SessionService", () => {
  it("verifies signed cookies, respects __Secure- precedence, and rejects tampering", () => {
    expect(extractAndVerifyBetterAuthSessionToken(undefined, SECRET)).toBeNull();

    const validCookie = signBetterAuthCookieValue("tok_123", SECRET);
    expect(
      extractAndVerifyBetterAuthSessionToken(`other=1; better-auth.session_token=${validCookie}`, SECRET),
    ).toBe("tok_123");

    const secureCookie = signBetterAuthCookieValue("tok_secure", SECRET);
    expect(
      extractAndVerifyBetterAuthSessionToken(
        `better-auth.session_token=${validCookie}; __Secure-better-auth.session_token=${secureCookie}`,
        SECRET,
      ),
    ).toBe("tok_secure");

    expect(() =>
      extractAndVerifyBetterAuthSessionToken(`better-auth.session_token=${validCookie}x`, SECRET),
    ).toThrow(CoreUnauthorizedError);
    expect(() =>
      extractAndVerifyBetterAuthSessionToken(
        `better-auth.session_token=${validCookie}`,
        "wrong-secret-key-at-least-32-chars",
      ),
    ).toThrow(CoreUnauthorizedError);
  });

  it("verifies session records against repository and rejects missing or expired sessions", async () => {
    const repo = new InMemoryCmsRepository();
    const sessions = new SessionService(repo);
    const now = new Date("2026-12-21T00:00:00.000Z");

    repo.seedAuthSession({
      sessionId: "s1",
      token: "valid-token",
      userId: "u1",
      email: "a@lubarchy.test",
      name: "Abdullah",
      expiresAt: new Date("2026-12-22T00:00:00.000Z"),
    });
    repo.seedAuthSession({
      sessionId: "s2",
      token: "expired-token",
      userId: "u1",
      email: "a@lubarchy.test",
      name: "Abdullah",
      expiresAt: new Date("2026-12-20T00:00:00.000Z"),
    });

    const validCookie = `better-auth.session_token=${signBetterAuthCookieValue("valid-token", SECRET)}`;
    const result = await sessions.verifySessionCookie(validCookie, SECRET, now);
    expect(result?.userId).toBe("u1");

    const unknownCookie = `better-auth.session_token=${signBetterAuthCookieValue("missing", SECRET)}`;
    await expect(sessions.verifySessionCookie(unknownCookie, SECRET, now)).rejects.toThrow(
      CoreUnauthorizedError,
    );

    const expiredCookie = `better-auth.session_token=${signBetterAuthCookieValue("expired-token", SECRET)}`;
    await expect(sessions.verifySessionCookie(expiredCookie, SECRET, now)).rejects.toThrow(
      CoreUnauthorizedError,
    );
  });
});
