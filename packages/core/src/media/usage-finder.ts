import type {
  ContentEntryRecord,
  ContentTypeRecord,
  MediaUsageReference,
} from "../repositories/cms-repository.js";

export function collectMediaUsageFromEntries(
  assetId: string,
  contentTypes: readonly ContentTypeRecord[],
  entries: readonly ContentEntryRecord[],
): MediaUsageReference[] {
  const typeMap = new Map<string, ContentTypeRecord>(contentTypes.map((ct) => [ct.id, ct]));
  const references: MediaUsageReference[] = [];

  for (const entry of entries) {
    const contentType = typeMap.get(entry.contentTypeId);
    if (!contentType) continue;

    for (const field of contentType.fields) {
      const value = entry.data[field.key];
      if (value === undefined || value === null) continue;

      let matched = false;
      if (field.type === "media") {
        matched =
          value === assetId || (Array.isArray(value) && value.some((item) => item === assetId));
      } else if (field.type === "richtext" || field.type === "json") {
        const serialized = typeof value === "string" ? value : JSON.stringify(value);
        matched = serialized.includes(assetId);
      }

      if (matched) {
        references.push({
          entryId: entry.id,
          contentTypeId: contentType.id,
          contentTypeSlug: contentType.slug,
          locale: entry.locale,
          status: entry.status,
          fieldKey: field.key,
        });
      }
    }
  }

  return references;
}
