import { describe, expect, it } from "vitest";
import { CoreValidationError } from "../errors.js";
import { signPreviewToken, verifyPreviewToken } from "./preview-token.js";

const SECRET = "super-secret-preview-key-32-chars!";

describe("preview-token", () => {
  it("signs and verifies a valid token", () => {
    const nowMs = Date.parse("2026-12-21T00:00:00.000Z");
    const { token, expiresAt } = signPreviewToken(
      { tenantSlug: "acme", contentTypeSlug: "articles", entryId: "entry-1" },
      SECRET,
      300,
      nowMs,
    );

    expect(expiresAt.toISOString()).toBe("2026-12-21T00:05:00.000Z");

    const verified = verifyPreviewToken(token, SECRET, nowMs + 60_000);
    expect(verified).toEqual({
      tenantSlug: "acme",
      contentTypeSlug: "articles",
      entryId: "entry-1",
      exp: Math.floor(nowMs / 1000) + 300,
    });
  });

  it("rejects tampered, wrong-secret, and expired tokens", () => {
    const nowMs = Date.parse("2026-12-21T00:00:00.000Z");
    const { token } = signPreviewToken(
      { tenantSlug: "acme", contentTypeSlug: "articles", entryId: "entry-1" },
      SECRET,
      60,
      nowMs,
    );

    expect(() => verifyPreviewToken(`${token}x`, SECRET, nowMs)).toThrow(CoreValidationError);
    expect(() => verifyPreviewToken(token, "another-secret-key-at-least-16", nowMs)).toThrow(
      CoreValidationError,
    );
    expect(() => verifyPreviewToken(token, SECRET, nowMs + 61_000)).toThrow(CoreValidationError);
  });
});
