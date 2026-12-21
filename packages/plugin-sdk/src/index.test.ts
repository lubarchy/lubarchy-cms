import { describe, expect, it } from "vitest";
import { definePlugin } from "./index";

describe("definePlugin", () => {
  it("freezes a valid plugin manifest", () => {
    const plugin = definePlugin({
      id: "seo-pack",
      name: "SEO Pack",
      version: "0.1.0",
    });

    expect(plugin.id).toBe("seo-pack");
    expect(Object.isFrozen(plugin)).toBe(true);
  });

  it("rejects invalid plugin ids", () => {
    expect(() =>
      definePlugin({
        id: "Invalid_ID",
        name: "Bad",
        version: "0.1.0",
      }),
    ).toThrow();
  });

  it("rejects non-semver versions", () => {
    expect(() =>
      definePlugin({
        id: "seo-pack",
        name: "SEO Pack",
        version: "v1",
      }),
    ).toThrow();
  });
});
