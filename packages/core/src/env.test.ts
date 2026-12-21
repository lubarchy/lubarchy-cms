import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

describe("parseEnv", () => {
  it("accepts a valid environment", () => {
    const env = parseEnv({
      DATABASE_URL: "postgres://lubarchy:secret@localhost:5432/lubarchy_cms",
      BETTER_AUTH_SECRET: "a".repeat(32),
      BETTER_AUTH_URL: "http://localhost:3000",
    });

    expect(env.DATABASE_URL).toContain("lubarchy_cms");
  });

  it("rejects short auth secrets", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgres://lubarchy:secret@localhost:5432/lubarchy_cms",
        BETTER_AUTH_SECRET: "too-short",
        BETTER_AUTH_URL: "http://localhost:3000",
      }),
    ).toThrow();
  });
});
