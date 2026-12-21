export interface FieldDiffEntry {
  field: string;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
}

function stableStringify(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(",")}}`;
}

export function diffEntryData(
  fromData: Record<string, unknown>,
  toData: Record<string, unknown>,
): FieldDiffEntry[] {
  const keys = Array.from(new Set([...Object.keys(fromData), ...Object.keys(toData)])).sort();
  const changes: FieldDiffEntry[] = [];

  for (const field of keys) {
    const hasFrom = Object.prototype.hasOwnProperty.call(fromData, field);
    const hasTo = Object.prototype.hasOwnProperty.call(toData, field);
    const before = fromData[field];
    const after = toData[field];

    if (!hasFrom && hasTo) {
      changes.push({ field, kind: "added", after });
      continue;
    }
    if (hasFrom && !hasTo) {
      changes.push({ field, kind: "removed", before });
      continue;
    }
    if (stableStringify(before) !== stableStringify(after)) {
      changes.push({ field, kind: "changed", before, after });
    }
  }

  return changes;
}
