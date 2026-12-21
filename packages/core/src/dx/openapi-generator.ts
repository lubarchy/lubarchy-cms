import type { FieldSchemaConfig } from "../db/schema/content.js";
import type { ContentTypeRecord, TenantRecord } from "../repositories/cms-repository.js";

function toPascalCase(slug: string): string {
  return slug
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join("");
}

function fieldToJsonSchema(field: FieldSchemaConfig): Record<string, unknown> {
  switch (field.type) {
    case "text":
    case "slug":
    case "media":
      return { type: "string" };
    case "date":
      return { type: "string", format: "date-time" };
    case "richtext":
      return { oneOf: [{ type: "string" }, { type: "object" }] };
    case "number":
      return field.options?.integer === true ? { type: "integer" } : { type: "number" };
    case "boolean":
      return { type: "boolean" };
    case "enum": {
      const vals = Array.isArray(field.options?.values)
        ? field.options.values.map(String)
        : [];
      return { type: "string", enum: vals };
    }
    case "relation":
      return field.options?.many === true
        ? { type: "array", items: { type: "string" } }
        : { type: "string" };
    default:
      return {};
  }
}

export function generateTenantOpenApiSpec(
  tenant: TenantRecord,
  contentTypes: readonly ContentTypeRecord[],
  serverUrl = "http://localhost:4000",
): Record<string, unknown> {
  const schemas: Record<string, unknown> = {};
  const paths: Record<string, unknown> = {};

  for (const ct of contentTypes) {
    const schemaName = toPascalCase(ct.slug) || "Entry";
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    for (const field of ct.fields) {
      properties[field.key] = fieldToJsonSchema(field);
      if (field.required) required.push(field.key);
    }

    schemas[schemaName] = {
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
      additionalProperties: false,
    };

    const collectionPath = `/api/v1/delivery/${tenant.slug}/${ct.slug}`;
    paths[collectionPath] = {
      get: {
        summary: `List published ${ct.name}`,
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "locale", in: "query", schema: { type: "string" } },
          { name: "fallback", in: "query", schema: { type: "boolean" } },
          { name: "sort", in: "query", schema: { type: "string" } },
          { name: "fields", in: "query", schema: { type: "string" } },
          { name: "populate", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20 } },
          { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
        ],
        responses: {
          "200": {
            description: `Published ${ct.name} collection`,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string" },
                          locale: { type: "string" },
                          publishedAt: { type: ["string", "null"] },
                          data: { $ref: `#/components/schemas/${schemaName}` },
                        },
                      },
                    },
                    meta: {
                      type: "object",
                      properties: {
                        total: { type: "integer" },
                        limit: { type: "integer" },
                        offset: { type: "integer" },
                      },
                    },
                  },
                },
              },
            },
          },
          "401": { description: "Unauthorized" },
          "403": { description: "Forbidden" },
        },
      },
    };

    paths[`${collectionPath}/{entryId}`] = {
      get: {
        summary: `Get published ${ct.name} entry by ID`,
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "entryId", in: "path", required: true, schema: { type: "string" } },
          { name: "fields", in: "query", schema: { type: "string" } },
          { name: "populate", in: "query", schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: `Published ${ct.name} entry`,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        locale: { type: "string" },
                        publishedAt: { type: ["string", "null"] },
                        data: { $ref: `#/components/schemas/${schemaName}` },
                      },
                    },
                  },
                },
              },
            },
          },
          "404": { description: "Not found" },
        },
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: `${tenant.name} — Lubarchy CMS Delivery API`,
      version: "1.0.0",
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "API Key (lbcms_...)",
        },
      },
      schemas,
    },
    paths,
  };
}
