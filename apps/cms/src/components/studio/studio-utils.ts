import type { ContentStatus, TenantRole } from "@/lib/api-client";

export const BUILT_IN_TYPES = [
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
];

export const WORKFLOW_STATUSES: ContentStatus[] = [
  "draft",
  "in_review",
  "scheduled",
  "published",
  "archived",
];

export const TRANSITION_LABELS: Record<ContentStatus, string> = {
  draft: "استعادة كمسودة",
  in_review: "إرسال للمراجعة",
  scheduled: "جدولة",
  published: "نشر",
  archived: "أرشفة",
};

export const ALLOWED_UI_TRANSITIONS: Record<ContentStatus, ContentStatus[]> = {
  draft: ["in_review", "published", "archived"],
  in_review: ["draft", "published", "archived"],
  scheduled: ["draft", "published", "archived"],
  published: ["in_review", "draft", "archived"],
  archived: ["draft"],
};

export const ROLE_OPTIONS: TenantRole[] = ["owner", "admin", "editor", "author", "viewer"];

export const AVAILABLE_API_SCOPES = [
  "delivery:read",
  "content:read",
  "content:write",
  "media:read",
  "media:write",
  "plugins:manage",
  "*",
];

export interface FieldDraft {
  key: string;
  label: string;
  type: string;
  required: boolean;
  enumValues: string;
}

export function emptyField(): FieldDraft {
  return { key: "", label: "", type: "text", required: false, enumValues: "" };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function statusBadgeClass(status: ContentStatus): string {
  switch (status) {
    case "published":
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    case "in_review":
      return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    case "scheduled":
      return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    case "archived":
      return "bg-zinc-500/15 text-zinc-400 border-zinc-600/40";
    default:
      return "bg-zinc-800 text-zinc-300 border-zinc-700";
  }
}
