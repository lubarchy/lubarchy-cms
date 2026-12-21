import { describe, expect, it } from "vitest";
import { CoreNotFoundError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "../services/cms-service.js";
import { DeliveryService } from "./delivery-service.js";

describe("DeliveryService", () => {
  it("returns only published entries, filters, sorts, projects fields, and populates only published relations", async () => {
    const repo = new InMemoryCmsRepository();
    const cms = new CmsService(repo, new PluginHost());
    const delivery = new DeliveryService(repo, cms);

    const tenant = await cms.createTenant({ slug: "blog", name: "Blog" });
    await cms.createContentType(tenant.id, {
      slug: "authors",
      name: "Authors",
      fields: [{ key: "name", label: "Name", type: "text", required: true }],
    });
    await cms.createContentType(tenant.id, {
      slug: "articles",
      name: "Articles",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "category", label: "Category", type: "text", required: true },
        { key: "order", label: "Order", type: "number" },
        { key: "author", label: "Author", type: "relation" },
      ],
    });

    const pubAuthor = await cms.createEntry(tenant.id, "authors", {
      status: "published",
      data: { name: "Abdullah" },
    });
    const draftAuthor = await cms.createEntry(tenant.id, "authors", {
      status: "draft",
      data: { name: "Hidden" },
    });

    const draftArticle = await cms.createEntry(tenant.id, "articles", {
      status: "draft",
      data: { title: "Draft", category: "news", order: 0 },
    });
    await cms.createEntry(tenant.id, "articles", {
      status: "published",
      data: { title: "Second", category: "news", order: 2, author: draftAuthor.id },
    });
    const firstPublished = await cms.createEntry(tenant.id, "articles", {
      status: "published",
      data: { title: "First", category: "news", order: 1, author: pubAuthor.id },
    });
    await cms.createEntry(tenant.id, "articles", {
      status: "published",
      data: { title: "Guide", category: "guide", order: 3 },
    });

    // Draft entry never exposed
    await expect(
      delivery.getPublishedById(tenant.id, "articles", draftArticle.id),
    ).rejects.toThrow(CoreNotFoundError);

    const res = await delivery.listPublished(tenant.id, "articles", {
      filters: { category: "news" },
      sort: "order:asc",
      fields: ["title", "author"],
      populate: ["author"],
      limit: 10,
      offset: 0,
    });

    expect(res.meta.total).toBe(2);
    expect(res.data[0]?.id).toBe(firstPublished.id);
    expect(res.data[0]?.data.category).toBeUndefined();
    expect((res.data[0]?.data.author as { data: { name: string } })?.data.name).toBe("Abdullah");
    // Draft author must NOT leak through populate
    expect(res.data[1]?.data.author).toBeNull();
  });
});
