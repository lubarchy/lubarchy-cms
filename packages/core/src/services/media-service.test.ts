import { describe, expect, it } from "vitest";
import { CoreConflictError, CoreNotFoundError, CoreValidationError } from "../errors.js";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "./cms-service.js";
import { MAX_MEDIA_SIZE_BYTES, MediaService } from "./media-service.js";

const S3_CONFIG = {
  endpoint: "http://localhost:9000",
  region: "us-east-1",
  bucket: "lubarchy-media",
  accessKeyId: "minioadmin",
  secretAccessKey: "minioadmin",
};

describe("MediaService", () => {
  function setup() {
    const repo = new InMemoryCmsRepository();
    const cms = new CmsService(repo, new PluginHost());
    const media = new MediaService(repo);
    return { cms, media };
  }

  it("manages folders with tenant isolation and validates MIME and size limits", async () => {
    const { cms, media } = setup();
    const t1 = await cms.createTenant({ slug: "alpha", name: "Alpha" });
    const t2 = await cms.createTenant({ slug: "beta", name: "Beta" });

    const root = await media.createFolder(t1.id, { name: "Images" });
    const child = await media.createFolder(t1.id, { name: "Heroes", parentId: root.id });
    expect(child.path).toBe("/images/heroes");

    await expect(media.createFolder(t2.id, { name: "Bad", parentId: root.id })).rejects.toThrow(
      CoreNotFoundError,
    );

    await expect(
      media.requestUpload(
        t1.id,
        { filename: "xss.svg", mimeType: "image/svg+xml", sizeBytes: 100 },
        S3_CONFIG,
      ),
    ).rejects.toThrow(CoreValidationError);

    await expect(
      media.requestUpload(
        t1.id,
        { filename: "index.html", mimeType: "text/html", sizeBytes: 100 },
        S3_CONFIG,
      ),
    ).rejects.toThrow(CoreValidationError);

    await expect(
      media.requestUpload(
        t1.id,
        { filename: "huge.mp4", mimeType: "video/mp4", sizeBytes: MAX_MEDIA_SIZE_BYTES + 1 },
        S3_CONFIG,
      ),
    ).rejects.toThrow(CoreValidationError);
  });

  it("supports upload/confirm, filtering, focal point validation, usage tracking, and safe delete", async () => {
    const { cms, media } = setup();
    const tenant = await cms.createTenant({ slug: "site", name: "Site" });
    const folder = await media.createFolder(tenant.id, { name: "Banners" });

    const { asset, upload } = await media.requestUpload(
      tenant.id,
      {
        filename: "hero.webp",
        mimeType: "image/webp",
        sizeBytes: 2048,
        folderId: folder.id,
        altText: "Hero banner",
        tags: ["Hero", "home", "hero"],
      },
      S3_CONFIG,
    );

    expect(asset.status).toBe("pending");
    expect(asset.tags).toEqual(["Hero", "home"]);
    expect(upload.method).toBe("PUT");

    await expect(
      media.confirmUpload(tenant.id, asset.id, { focalPoint: { x: 1.5, y: 0.5 } }),
    ).rejects.toThrow(CoreValidationError);

    const ready = await media.confirmUpload(tenant.id, asset.id, {
      width: 1920,
      height: 1080,
      focalPoint: { x: 0.5, y: 0.4 },
    });
    expect(ready.status).toBe("ready");
    expect(ready.width).toBe(1920);

    const filtered = await media.listAssets(tenant.id, {
      folderId: folder.id,
      tag: "HOME",
      search: "hero",
    });
    expect(filtered).toHaveLength(1);

    // Attach media asset to a content entry -> blocks normal delete
    await cms.createContentType(tenant.id, {
      slug: "pages",
      name: "Pages",
      fields: [{ key: "cover", label: "Cover", type: "media", required: true }],
    });
    await cms.createEntry(tenant.id, "pages", {
      data: { cover: asset.id },
    });

    const usage = await media.getAssetUsage(tenant.id, asset.id);
    expect(usage.usageCount).toBe(1);
    expect(usage.references[0]?.contentTypeSlug).toBe("pages");
    expect(usage.references[0]?.fieldKey).toBe("cover");

    await expect(media.deleteAsset(tenant.id, asset.id)).rejects.toThrow(CoreConflictError);

    // Force delete succeeds
    await media.deleteAsset(tenant.id, asset.id, { force: true });
    await expect(media.getAsset(tenant.id, asset.id)).rejects.toThrow(CoreNotFoundError);
  });
});
