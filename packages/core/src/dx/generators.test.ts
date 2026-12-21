import { describe, expect, it } from "vitest";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "../services/cms-service.js";
import { generateTenantOpenApiSpec } from "./openapi-generator.js";
import { generateTenantTypeScriptTypes } from "./types-generator.js";

describe("DX generators", () => {
  it("generates OpenAPI 3.1 spec and TypeScript interfaces for tenant content types", async () => {
    const cms = new CmsService(new InMemoryCmsRepository(), new PluginHost());
    const tenant = await cms.createTenant({ slug: "acme", name: "Acme Corp" });
    const ct = await cms.createContentType(tenant.id, {
      slug: "blog-posts",
      name: "Blog Posts",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        {
          key: "kind",
          label: "Kind",
          type: "enum",
          required: true,
          options: { values: ["news", "release"] },
        },
        { key: "views", label: "Views", type: "number" },
      ],
    });

    const spec = generateTenantOpenApiSpec(tenant, [ct], "https://api.example.com");
    expect(spec.openapi).toBe("3.1.0");
    const schemas = (spec.components as { schemas: Record<string, unknown> }).schemas;
    expect(schemas.BlogPosts).toBeDefined();
    const paths = spec.paths as Record<string, unknown>;
    expect(paths["/api/v1/delivery/acme/blog-posts"]).toBeDefined();

    const ts = generateTenantTypeScriptTypes(tenant, [ct]);
    expect(ts).toContain("export interface BlogPostsFields");
    expect(ts).toContain("title: string;");
    expect(ts).toContain('kind: "news" | "release";');
    expect(ts).toContain("views?: number;");
    expect(ts).toContain('"blog-posts": BlogPostsFields;');
  });
});
