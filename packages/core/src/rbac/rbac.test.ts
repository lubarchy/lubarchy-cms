import { describe, expect, it } from "vitest";
import { CoreForbiddenError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "../services/cms-service.js";
import { RbacService } from "../services/rbac-service.js";
import { hasPermission } from "./rbac.js";

describe("rbac & RbacService", () => {
  it("matches exact, wildcard, content-type, and locale-scoped permissions", () => {
    expect(hasPermission(["*"], { action: "plugins:manage" })).toBe(true);
    expect(hasPermission(["content:*"], { action: "content:publish" })).toBe(true);
    expect(
      hasPermission(["content:publish:articles:ar"], {
        action: "content:publish",
        contentTypeSlug: "articles",
        locale: "ar",
      }),
    ).toBe(true);
    expect(
      hasPermission(["content:publish:articles:ar"], {
        action: "content:publish",
        contentTypeSlug: "articles",
        locale: "en",
      }),
    ).toBe(false);
  });

  it("enforces built-in roles, custom roles, and tenant membership", async () => {
    const repo = new InMemoryCmsRepository();
    const host = new PluginHost();
    const cms = new CmsService(repo, host);
    const rbac = new RbacService(repo, host);

    const tenant = await cms.createTenant({ slug: "corp", name: "Corp" });
    repo.seedUser({ id: "viewer-1", name: "Viewer", email: "viewer-1@lubarchy.test" });
    repo.seedUser({ id: "author-1", name: "Author", email: "author-1@lubarchy.test" });
    await rbac.assignMemberRole(tenant.id, "viewer-1", "viewer");
    await rbac.assignMemberRole(tenant.id, "author-1", "author");
    await rbac.createCustomRole(tenant.id, {
      slug: "arabic-publisher",
      name: "Arabic Publisher",
      permissions: ["content:publish:articles:ar"],
    });

    await expect(
      rbac.assertPermission(tenant.id, { type: "user", id: "viewer-1" }, { action: "content:read" }),
    ).resolves.toBeUndefined();
    await expect(
      rbac.assertPermission(tenant.id, { type: "user", id: "viewer-1" }, { action: "content:write" }),
    ).rejects.toThrow(CoreForbiddenError);

    // Author can publish Arabic articles only when paired with custom role
    await expect(
      rbac.assertPermission(
        tenant.id,
        { type: "user", id: "author-1" },
        { action: "content:publish", contentTypeSlug: "articles", locale: "ar" },
      ),
    ).rejects.toThrow(CoreForbiddenError);

    await expect(
      rbac.assertPermission(
        tenant.id,
        { type: "user", id: "author-1", customRoleSlug: "arabic-publisher" },
        { action: "content:publish", contentTypeSlug: "articles", locale: "ar" },
      ),
    ).resolves.toBeUndefined();

    // Non-member denied
    await expect(
      rbac.assertPermission(tenant.id, { type: "user", id: "stranger" }, { action: "content:read" }),
    ).rejects.toThrow(CoreForbiddenError);
  });
});
