import { describe, expect, it } from "vitest";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { attributedUserId } from "./attribution.js";
import { describeActorAttribution } from "./attribution.scenarios.js";

describe("attributedUserId", () => {
  it("keeps user ids and drops API keys and the system actor", () => {
    expect(attributedUserId("u1", "user")).toBe("u1");
    expect(attributedUserId("u1")).toBe("u1");
    expect(attributedUserId("key-1", "api_key")).toBeNull();
    expect(attributedUserId("local-dev", "system")).toBeNull();
    expect(attributedUserId(null, "user")).toBeNull();
  });
});

describeActorAttribution("in-memory", async () => {
  const repo = new InMemoryCmsRepository();
  return { repo, seedUser: async (user) => repo.seedUser(user) };
});
