import { describe, expect, it } from "vitest";
import { diffEntryData } from "./diff.js";

describe("diffEntryData", () => {
  it("detects added, removed, and changed fields while ignoring object key order", () => {
    const changes = diffEntryData(
      {
        title: "Old",
        removed: true,
        meta: { b: 2, a: 1 },
      },
      {
        title: "New",
        added: 42,
        meta: { a: 1, b: 2 },
      },
    );

    expect(changes).toEqual([
      { field: "added", kind: "added", after: 42 },
      { field: "removed", kind: "removed", before: true },
      { field: "title", kind: "changed", before: "Old", after: "New" },
    ]);
  });
});
