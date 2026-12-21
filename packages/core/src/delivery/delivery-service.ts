import { CoreNotFoundError } from "../errors.js";
import type {
  CmsRepository,
  ContentEntryRecord,
  ContentTypeRecord,
} from "../repositories/cms-repository.js";
import type { CmsService, ResolvedContentEntryRecord } from "../services/cms-service.js";

export interface DeliveryQueryOptions {
  locale?: string;
  fallback?: boolean;
  filters?: Record<string, string>;
  sort?: string;
  fields?: string[];
  populate?: string[];
  limit?: number;
  offset?: number;
}

export interface DeliveryEntryView {
  id: string;
  translationGroupId: string;
  locale: string;
  resolvedLocale?: string;
  isFallback?: boolean;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  data: Record<string, unknown>;
}

function getComparableValue(entry: ContentEntryRecord, field: string): unknown {
  if (field === "createdAt" || field === "updatedAt" || field === "publishedAt") {
    const dt = entry[field];
    return dt ? dt.getTime() : 0;
  }
  const key = field.startsWith("data.") ? field.slice(5) : field;
  return entry.data[key];
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function projectFields(
  data: Record<string, unknown>,
  fields?: string[],
): Record<string, unknown> {
  if (!fields || fields.length === 0) return data;
  const projected: Record<string, unknown> = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(data, field)) {
      projected[field] = data[field];
    }
  }
  return projected;
}

export class DeliveryService {
  constructor(
    private readonly repo: CmsRepository,
    private readonly cms: CmsService,
  ) {}

  private async populateRelations(
    tenantId: string,
    contentType: ContentTypeRecord,
    data: Record<string, unknown>,
    populate?: string[],
  ): Promise<Record<string, unknown>> {
    if (!populate || populate.length === 0) return data;
    const populateAll = populate.includes("*");
    const requestedSet = new Set(populate);
    const nextData: Record<string, unknown> = { ...data };

    for (const field of contentType.fields) {
      if (field.type !== "relation") continue;
      if (!populateAll && !requestedSet.has(field.key)) continue;

      const rawValue = nextData[field.key];
      if (typeof rawValue === "string") {
        const ref = await this.repo.getEntryByIdInTenant(tenantId, rawValue);
        nextData[field.key] =
          ref && ref.status === "published"
            ? {
                id: ref.id,
                locale: ref.locale,
                publishedAt: ref.publishedAt,
                data: ref.data,
              }
            : null;
      } else if (Array.isArray(rawValue)) {
        const resolved: Array<Record<string, unknown>> = [];
        for (const id of rawValue) {
          if (typeof id !== "string") continue;
          const ref = await this.repo.getEntryByIdInTenant(tenantId, id);
          if (ref && ref.status === "published") {
            resolved.push({
              id: ref.id,
              locale: ref.locale,
              publishedAt: ref.publishedAt,
              data: ref.data,
            });
          }
        }
        nextData[field.key] = resolved;
      }
    }

    return nextData;
  }

  private async formatEntry(
    tenantId: string,
    contentType: ContentTypeRecord,
    entry: ResolvedContentEntryRecord,
    opts?: { fields?: string[]; populate?: string[] },
  ): Promise<DeliveryEntryView> {
    const populated = await this.populateRelations(tenantId, contentType, entry.data, opts?.populate);
    const data = projectFields(populated, opts?.fields);

    return {
      id: entry.id,
      translationGroupId: entry.translationGroupId,
      locale: entry.locale,
      ...(entry.resolvedLocale !== undefined ? { resolvedLocale: entry.resolvedLocale } : {}),
      ...(entry.isFallback !== undefined ? { isFallback: entry.isFallback } : {}),
      publishedAt: entry.publishedAt,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      data,
    };
  }

  async listPublished(
    tenantId: string,
    contentTypeSlug: string,
    opts?: DeliveryQueryOptions,
  ): Promise<{
    data: DeliveryEntryView[];
    meta: { total: number; limit: number; offset: number };
  }> {
    const contentType = await this.cms.getContentType(tenantId, contentTypeSlug);
    let entries = await this.cms.listEntries(tenantId, contentTypeSlug, {
      status: "published",
      locale: opts?.locale,
      fallback: opts?.fallback,
    });

    if (opts?.filters) {
      for (const [key, expected] of Object.entries(opts.filters)) {
        entries = entries.filter((entry) => {
          const val = entry.data[key];
          if (val === undefined || val === null) return false;
          return String(val) === expected;
        });
      }
    }

    if (opts?.sort) {
      let field = opts.sort;
      let desc = false;
      if (field.startsWith("-")) {
        desc = true;
        field = field.slice(1);
      } else if (field.includes(":")) {
        const [name, dir] = field.split(":");
        field = name ?? field;
        desc = dir?.toLowerCase() === "desc";
      }

      entries = [...entries].sort((a, b) => {
        const cmp = compareValues(getComparableValue(a, field), getComparableValue(b, field));
        return desc ? -cmp : cmp;
      });
    }

    const total = entries.length;
    const offset = Math.max(0, opts?.offset ?? 0);
    const limit = Math.min(100, Math.max(1, opts?.limit ?? 20));
    const slice = entries.slice(offset, offset + limit);

    const data = await Promise.all(
      slice.map((entry) =>
        this.formatEntry(tenantId, contentType, entry, {
          fields: opts?.fields,
          populate: opts?.populate,
        }),
      ),
    );

    return {
      data,
      meta: { total, limit, offset },
    };
  }

  async getPublishedById(
    tenantId: string,
    contentTypeSlug: string,
    entryId: string,
    opts?: { fields?: string[]; populate?: string[] },
  ): Promise<DeliveryEntryView> {
    const contentType = await this.cms.getContentType(tenantId, contentTypeSlug);
    const entry = await this.cms.getEntry(tenantId, contentTypeSlug, entryId);
    if (entry.status !== "published") {
      throw new CoreNotFoundError(
        `Published entry "${entryId}" not found in "${contentTypeSlug}"`,
      );
    }
    return this.formatEntry(tenantId, contentType, entry, opts);
  }
}
