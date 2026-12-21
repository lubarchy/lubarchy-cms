import { describe, expect, it } from "vitest";
import { CoreValidationError } from "../errors.js";
import { buildMediaTransformUrl, buildTenantStorageKey, presignS3Url } from "./s3-presigner.js";

const CONFIG = {
  endpoint: "http://localhost:9000",
  region: "us-east-1",
  bucket: "lubarchy-media",
  accessKeyId: "minioadmin",
  secretAccessKey: "minioadmin",
};

describe("s3-presigner", () => {
  it("sanitizes storage keys against path traversal", () => {
    const key = buildTenantStorageKey("t1", "a1", "../../evil folder/hero img?.png");
    expect(key).toBe("tenants/t1/a1/hero_img_.png");
  });

  it("generates deterministic SigV4 presigned PUT and GET URLs", () => {
    const now = new Date("2026-12-21T00:00:00.000Z");
    const put1 = presignS3Url({
      ...CONFIG,
      method: "PUT",
      key: "tenants/t1/a1/banner.webp",
      contentType: "image/webp",
      expiresInSeconds: 600,
      now,
    });
    const put2 = presignS3Url({
      ...CONFIG,
      method: "PUT",
      key: "tenants/t1/a1/banner.webp",
      contentType: "image/webp",
      expiresInSeconds: 600,
      now,
    });

    expect(put1.url).toBe(put2.url);
    expect(put1.headers).toEqual({ "Content-Type": "image/webp" });
    expect(put1.expiresAt.toISOString()).toBe("2026-12-21T00:10:00.000Z");

    const parsed = new URL(put1.url);
    expect(parsed.pathname).toBe("/lubarchy-media/tenants/t1/a1/banner.webp");
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-SignedHeaders")).toBe("content-type;host");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects invalid TTL and traversal keys", () => {
    expect(() =>
      presignS3Url({ ...CONFIG, method: "GET", key: "../secret", expiresInSeconds: 60 }),
    ).toThrow(CoreValidationError);
    expect(() =>
      presignS3Url({ ...CONFIG, method: "GET", key: "tenants/t1/a.png", expiresInSeconds: 0 }),
    ).toThrow(CoreValidationError);
  });

  it("builds image transform URLs with focal points", () => {
    const url = buildMediaTransformUrl("https://cdn.lubarchy.test/", "tenants/t1/a1/hero.png", {
      width: 800,
      format: "webp",
      quality: 82,
      focalPoint: { x: 0.4, y: 0.6 },
    });
    expect(url).toBe(
      "https://cdn.lubarchy.test/tenants/t1/a1/hero.png?w=800&format=webp&q=82&fp=0.4%2C0.6",
    );
  });
});
