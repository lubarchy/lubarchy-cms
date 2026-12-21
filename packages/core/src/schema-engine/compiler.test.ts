import { describe, expect, it } from "vitest";
import { z } from "zod";
import { definePlugin } from "@lubarchy/plugin-sdk";
import { CoreValidationError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { compileEntryDataSchema, validateContentTypeFields } from "./compiler.js";

describe("Schema Engine compiler", () => {
  it("validates all built-in field types and rejects unknown keys strictly", () => {
    const fields = [
      { key: "title", label: "Title", type: "text", required: true, options: { minLength: 2 } },
      { key: "body", label: "Body", type: "richtext" },
      { key: "views", label: "Views", type: "number", options: { integer: true, min: 0 } },
      { key: "featured", label: "Featured", type: "boolean" },
      { key: "publishDate", label: "Publish Date", type: "date" },
      {
        key: "category",
        label: "Category",
        type: "enum",
        required: true,
        options: { values: ["news", "guide"] },
      },
      { key: "slug", label: "Slug", type: "slug", required: true },
      { key: "cover", label: "Cover", type: "media" },
      { key: "meta", label: "Meta", type: "json" },
      { key: "author", label: "Author", type: "relation" },
      { key: "tags", label: "Tags", type: "relation", options: { many: true } },
    ];

    expect(() => validateContentTypeFields(fields)).not.toThrow();

    const schema = compileEntryDataSchema(fields);
    const valid = schema.safeParse({
      title: "Hello",
      body: { type: "doc", content: [] },
      views: 42,
      featured: true,
      publishDate: "2026-12-21T00:00:00.000Z",
      category: "news",
      slug: "hello-world",
      cover: "media-123",
      meta: { arbitrary: [1, 2, 3] },
      author: "author-1",
      tags: ["cms", "nestjs"],
    });
    expect(valid.success).toBe(true);

    // Unknown key rejected by .strict()
    const unknownKey = schema.safeParse({
      title: "Hello",
      category: "news",
      slug: "hello-world",
      unexpected: "nope",
    });
    expect(unknownKey.success).toBe(false);

    // Invalid enum rejected
    const badEnum = schema.safeParse({
      title: "Hello",
      category: "invalid",
      slug: "hello-world",
    });
    expect(badEnum.success).toBe(false);

    // Invalid slug rejected
    const badSlug = schema.safeParse({
      title: "Hello",
      category: "news",
      slug: "Bad Slug!",
    });
    expect(badSlug.success).toBe(false);
  });

  it("supports custom fields registered via PluginHost", () => {
    const host = new PluginHost();
    host.register(
      definePlugin({
        id: "seo",
        name: "SEO",
        version: "1.0.0",
        fields: [
          {
            type: "seo-meta",
            label: "SEO Meta",
            schema: z.object({ title: z.string().min(1), noIndex: z.boolean().optional() }),
          },
        ],
      }),
    );

    const fields = [{ key: "seo", label: "SEO", type: "seo-meta", required: true }];
    expect(() => validateContentTypeFields(fields, host)).not.toThrow();

    const schema = compileEntryDataSchema(fields, host);
    expect(schema.safeParse({ seo: { title: "Lubarchy CMS" } }).success).toBe(true);
    expect(schema.safeParse({ seo: { title: "" } }).success).toBe(false);
  });

  it("rejects duplicate keys, unknown field types, and malformed enum definitions", () => {
    expect(() =>
      validateContentTypeFields([
        { key: "title", label: "A", type: "text" },
        { key: "title", label: "B", type: "text" },
      ]),
    ).toThrow(CoreValidationError);

    expect(() =>
      validateContentTypeFields([{ key: "widget", label: "Widget", type: "nonexistent" }]),
    ).toThrow(CoreValidationError);

    expect(() =>
      validateContentTypeFields([{ key: "status", label: "Status", type: "enum" }]),
    ).toThrow(CoreValidationError);
  });
});
