import { describe, expect, it } from "vitest";
import { CoreNotFoundError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import type { CmsRepository } from "../repositories/cms-repository.js";
import { CmsService } from "./cms-service.js";
import { MediaService } from "./media-service.js";
import { RbacService } from "./rbac-service.js";

const S3_CONFIG = {
  endpoint: "http://localhost:9000",
  region: "us-east-1",
  bucket: "lubarchy-media",
  accessKeyId: "minioadmin",
  secretAccessKey: "minioadmin",
};

const API_KEY_ID = "0b6f3c2e-7a41-4d8e-9a0f-1c2d3e4f5a6b";

export interface AttributionHarness {
  repo: CmsRepository;
  seedUser(user: { id: string; name: string; email: string }): Promise<void>;
}

/**
 * Shared scenarios for who-did-it columns (created_by, updated_by, uploaded_by)
 * and tenant membership. They run against the in-memory repository in every
 * test run and against Postgres when TEST_DATABASE_URL is set, so both stores
 * must agree that only real users land in those columns.
 */
export function describeActorAttribution(
  label: string,
  makeHarness: () => Promise<AttributionHarness>,
): void {
  describe(`actor attribution (${label})`, () => {
    async function setup() {
      const harness = await makeHarness();
      const host = new PluginHost();
      const cms = new CmsService(harness.repo, host);
      const tenant = await cms.createTenant({ slug: "acme", name: "Acme" });
      await cms.createContentType(tenant.id, {
        slug: "articles",
        name: "Articles",
        fields: [{ key: "title", label: "Title", type: "text", required: true }],
      });
      return {
        ...harness,
        cms,
        tenant,
        media: new MediaService(harness.repo),
        rbac: new RbacService(harness.repo, host),
      };
    }

    it("stores a signed-in user in created_by and updated_by", async () => {
      const { repo, cms, tenant, seedUser } = await setup();
      await seedUser({ id: "editor-1", name: "Editor", email: "editor@lubarchy.test" });

      const entry = await cms.createEntry(tenant.id, "articles", {
        data: { title: "Hello" },
        actorId: "editor-1",
        actorType: "user",
      });
      expect(entry.createdBy).toBe("editor-1");

      const updated = await cms.updateEntry(tenant.id, "articles", entry.id, {
        data: { title: "Hello again" },
        actorId: "editor-1",
        actorType: "user",
      });
      expect(updated.updatedBy).toBe("editor-1");

      const versions = await repo.listEntryVersions(tenant.id, entry.id);
      expect(versions.map((v) => v.createdBy)).toEqual(["editor-1", "editor-1"]);
    });

    it("keeps API keys and the system actor out of the user columns", async () => {
      const { repo, cms, tenant } = await setup();

      const entry = await cms.createEntry(tenant.id, "articles", {
        data: { title: "From an API key" },
        actorId: API_KEY_ID,
        actorType: "api_key",
      });
      expect(entry.createdBy).toBeNull();
      expect(entry.updatedBy).toBeNull();

      const updated = await cms.updateEntry(tenant.id, "articles", entry.id, {
        data: { title: "From local dev" },
        actorId: "local-dev",
        actorType: "system",
      });
      expect(updated.updatedBy).toBeNull();

      const rolledBack = await cms.rollbackEntry(
        tenant.id,
        "articles",
        entry.id,
        1,
        API_KEY_ID,
        "api_key",
      );
      expect(rolledBack.data.title).toBe("From an API key");

      const versions = await repo.listEntryVersions(tenant.id, entry.id);
      expect(versions).toHaveLength(3);
      expect(versions.every((v) => v.createdBy === null)).toBe(true);
    });

    it("records API-key media uploads without an uploader", async () => {
      const { media, tenant } = await setup();
      const { asset } = await media.requestUpload(
        tenant.id,
        {
          filename: "hero.png",
          mimeType: "image/png",
          sizeBytes: 1024,
          actorId: API_KEY_ID,
          actorType: "api_key",
        },
        S3_CONFIG,
      );
      expect(asset.uploadedBy).toBeNull();
    });

    it("rejects members for users that do not exist", async () => {
      const { rbac, tenant, seedUser } = await setup();

      await expect(rbac.assignMemberRole(tenant.id, "ghost", "viewer")).rejects.toThrow(
        CoreNotFoundError,
      );
      expect(await rbac.listMembers(tenant.id)).toEqual([]);

      await seedUser({ id: "real-1", name: "Real", email: "real@lubarchy.test" });
      const member = await rbac.assignMemberRole(tenant.id, "real-1", "viewer");
      expect(member.userId).toBe("real-1");
    });
  });
}
