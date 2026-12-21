import { InMemoryCmsRepository } from "./in-memory-cms-repository.js";
import { describeFullCmsPersistence } from "./persistence.scenarios.js";

describeFullCmsPersistence("in-memory", async () => {
  const repo = new InMemoryCmsRepository();
  return {
    repo,
    seedUser: async (user) => {
      repo.seedUser(user);
    },
    seedSession: async (session) => {
      repo.seedAuthSession(session);
    },
  };
});
