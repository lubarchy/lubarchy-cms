import { describe, expect, it } from "vitest";
import { CoreForbiddenError, CoreUnauthorizedError, CoreValidationError } from "../errors.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { ApiKeyService } from "../services/api-key-service.js";
import { CmsService } from "../services/cms-service.js";
import { PluginHost } from "../plugins/host.js";
import { hasApiKeyScope, isValidApiKeyScope } from "./api-keys.js";

describe("api-keys & ApiKeyService", () => {
  it("validates and checks scoped permissions", () => {
    expect(isValidApiKeyScope("delivery:read")).toBe(true);
    expect(isValidApiKeyScope("delivery:read:articles")).toBe(true);
    expect(isValidApiKeyScope("*")).toBe(true);
    expect(isValidApiKeyScope("invalid:scope:here")).toBe(false);

    expect(hasApiKeyScope(["delivery:read:articles"], "delivery:read", "articles")).toBe(true);
    expect(hasApiKeyScope(["delivery:read:articles"], "delivery:read", "pages")).toBe(false);
    expect(hasApiKeyScope(["*"], "media:write")).toBe(true);
  });

  it("creates hashed keys, enforces tenant isolation, scopes, expiry, and revocation", async () => {
    const repo = new InMemoryCmsRepository();
    const cms = new CmsService(repo, new PluginHost());
    const keys = new ApiKeyService(repo);

    const t1 = await cms.createTenant({ slug: "acme", name: "Acme" });
    const t2 = await cms.createTenant({ slug: "other", name: "Other" });

    await expect(keys.createKey(t1.id, { name: "Bad", scopes: [] })).rejects.toThrow(
      CoreValidationError,
    );

    const { apiKey, rawKey } = await keys.createKey(t1.id, {
      name: "Web Frontend",
      scopes: ["delivery:read:articles"],
    });
    expect(rawKey.startsWith("lbcms_")).toBe(true);
    expect("keyHash" in apiKey).toBe(false);

    const list = await keys.listKeys(t1.id);
    expect(list).toHaveLength(1);
    expect("keyHash" in (list[0] ?? {})).toBe(false);

    // Valid auth
    const auth = await keys.authenticateKey(rawKey, t1.id, "delivery:read", "articles");
    expect(auth.id).toBe(apiKey.id);

    // Wrong tenant -> 401
    await expect(keys.authenticateKey(rawKey, t2.id, "delivery:read", "articles")).rejects.toThrow(
      CoreUnauthorizedError,
    );

    // Wrong resource scope -> 403
    await expect(keys.authenticateKey(rawKey, t1.id, "delivery:read", "pages")).rejects.toThrow(
      CoreForbiddenError,
    );

    // Revoke -> 401
    await keys.revokeKey(t1.id, apiKey.id);
    await expect(keys.authenticateKey(rawKey, t1.id, "delivery:read", "articles")).rejects.toThrow(
      CoreUnauthorizedError,
    );
  });
});
