import { describe, expect, it } from "vitest";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { AuditService } from "./audit-service.js";
import { CmsService } from "./cms-service.js";

describe("AuditService", () => {
  it("records append-only tenant-isolated logs and filters cleanly", async () => {
    const repo = new InMemoryCmsRepository();
    const cms = new CmsService(repo, new PluginHost());
    const audit = new AuditService(repo);

    const t1 = await cms.createTenant({ slug: "one", name: "One" });
    const t2 = await cms.createTenant({ slug: "two", name: "Two" });

    await audit.record(t1.id, {
      actorId: "u1",
      actorType: "user",
      action: "entry.created",
      resourceType: "content_entry",
      resourceId: "e1",
    });
    await audit.record(t1.id, {
      actorId: "u2",
      actorType: "user",
      action: "plugin.configured",
      resourceType: "tenant_plugin",
      resourceId: "seo",
    });
    await audit.record(t2.id, {
      actorId: "u1",
      actorType: "user",
      action: "entry.created",
      resourceType: "content_entry",
      resourceId: "e99",
    });

    const t1Logs = await audit.list(t1.id);
    expect(t1Logs).toHaveLength(2);

    const filtered = await audit.list(t1.id, { resourceType: "tenant_plugin", actorId: "u2" });
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.resourceId).toBe("seo");
  });
});
