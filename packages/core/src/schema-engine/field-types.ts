import { z } from "zod";
import type { FieldSchemaConfig } from "../db/schema/content.js";
import { CoreValidationError } from "../errors.js";

export const BUILT_IN_FIELD_TYPES = [
  "text",
  "richtext",
  "number",
  "boolean",
  "date",
  "enum",
  "slug",
  "media",
  "json",
  "relation",
] as const;

export type BuiltInFieldType = (typeof BUILT_IN_FIELD_TYPES)[number];

const BUILT_IN_SET = new Set<string>(BUILT_IN_FIELD_TYPES);

export function isBuiltInFieldType(type: string): type is BuiltInFieldType {
  return BUILT_IN_SET.has(type);
}

export function extractEnumValues(options?: Record<string, unknown>): [string, ...string[]] | null {
  const raw = options?.values;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  if (!raw.every((item): item is string => typeof item === "string" && item.length > 0)) {
    return null;
  }
  const [first, ...rest] = raw;
  return first !== undefined ? [first, ...rest] : null;
}

export function resolveBuiltInFieldSchema(field: FieldSchemaConfig): z.ZodTypeAny | null {
  if (!isBuiltInFieldType(field.type)) {
    return null;
  }

  const options = field.options ?? {};

  switch (field.type) {
    case "text": {
      let schema = z.string();
      if (typeof options.minLength === "number" && Number.isFinite(options.minLength)) {
        schema = schema.min(options.minLength);
      }
      if (typeof options.maxLength === "number" && Number.isFinite(options.maxLength)) {
        schema = schema.max(options.maxLength);
      }
      if (typeof options.pattern === "string" && options.pattern.length > 0) {
        try {
          schema = schema.regex(new RegExp(options.pattern));
        } catch {
          throw new CoreValidationError(`Invalid regex pattern for field "${field.key}"`);
        }
      }
      return schema;
    }
    case "richtext":
      return z.union([z.string(), z.record(z.unknown())]);
    case "number": {
      let schema = z.number();
      if (options.integer === true) {
        schema = schema.int();
      }
      if (typeof options.min === "number" && Number.isFinite(options.min)) {
        schema = schema.min(options.min);
      }
      if (typeof options.max === "number" && Number.isFinite(options.max)) {
        schema = schema.max(options.max);
      }
      return schema;
    }
    case "boolean":
      return z.boolean();
    case "date":
      return z.string().refine((value) => !Number.isNaN(Date.parse(value)), "Invalid ISO date");
    case "enum": {
      const values = extractEnumValues(options);
      if (!values) {
        throw new CoreValidationError(
          `Enum field "${field.key}" requires a non-empty string[] in options.values`,
        );
      }
      return z.enum(values);
    }
    case "slug":
      return z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid slug");
    case "media":
      return z.string().min(1);
    case "json":
      return z.unknown();
    case "relation":
      return options.many === true ? z.array(z.string().min(1)) : z.string().min(1);
  }
}
