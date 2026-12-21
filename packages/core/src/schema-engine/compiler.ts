import { z } from "zod";
import type { FieldSchemaConfig } from "../db/schema/content.js";
import { CoreValidationError } from "../errors.js";
import type { PluginHost } from "../plugins/host.js";
import {
  extractEnumValues,
  isBuiltInFieldType,
  resolveBuiltInFieldSchema,
} from "./field-types.js";

export const FieldSchemaConfigZod = z.object({
  key: z
    .string()
    .regex(/^[a-z][a-zA-Z0-9_]{0,63}$/, "Field key must start with a lowercase letter"),
  label: z.string().min(1, "Field label is required").max(120),
  type: z.string().min(1, "Field type is required"),
  required: z.boolean().optional(),
  localized: z.boolean().optional(),
  options: z.record(z.unknown()).optional(),
});

function getCustomFieldMap(pluginHost?: PluginHost): Map<string, z.ZodTypeAny> {
  const map = new Map<string, z.ZodTypeAny>();
  for (const field of pluginHost?.getCustomFields() ?? []) {
    map.set(field.type, field.schema);
  }
  return map;
}

export function validateContentTypeFields(
  fields: readonly FieldSchemaConfig[],
  pluginHost?: PluginHost,
): void {
  const seenKeys = new Set<string>();
  const customFields = getCustomFieldMap(pluginHost);

  for (const field of fields) {
    const parsed = FieldSchemaConfigZod.safeParse(field);
    if (!parsed.success) {
      throw new CoreValidationError(
        `Invalid field configuration for "${field?.key ?? "unknown"}"`,
        parsed.error.flatten(),
      );
    }

    if (seenKeys.has(parsed.data.key)) {
      throw new CoreValidationError(`Duplicate field key "${parsed.data.key}"`);
    }
    seenKeys.add(parsed.data.key);

    if (!isBuiltInFieldType(parsed.data.type) && !customFields.has(parsed.data.type)) {
      throw new CoreValidationError(
        `Unknown field type "${parsed.data.type}" on field "${parsed.data.key}"`,
      );
    }

    if (parsed.data.type === "enum" && !extractEnumValues(parsed.data.options)) {
      throw new CoreValidationError(
        `Enum field "${parsed.data.key}" requires a non-empty string[] in options.values`,
      );
    }

    if (parsed.data.type === "text" && typeof parsed.data.options?.pattern === "string") {
      try {
        new RegExp(parsed.data.options.pattern);
      } catch {
        throw new CoreValidationError(`Invalid regex pattern for field "${parsed.data.key}"`);
      }
    }
  }
}

export function compileEntryDataSchema(
  fields: readonly FieldSchemaConfig[],
  pluginHost?: PluginHost,
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const customFields = getCustomFieldMap(pluginHost);
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const field of fields) {
    const builtIn = resolveBuiltInFieldSchema(field);
    const baseSchema = builtIn ?? customFields.get(field.type);

    if (!baseSchema) {
      throw new CoreValidationError(
        `Unknown field type "${field.type}" on field "${field.key}"`,
      );
    }

    shape[field.key] = field.required ? baseSchema : baseSchema.nullish();
  }

  return z.object(shape).strict();
}
