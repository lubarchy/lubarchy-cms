import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PluginHost } from "../plugins/host.js";
import { InMemoryCmsRepository } from "../repositories/in-memory-cms-repository.js";
import { CmsService } from "../services/cms-service.js";
import { MediaService } from "../services/media-service.js";
import type { S3PresignConfig } from "./s3-presigner.js";

// Runs only when TEST_S3_ENDPOINT points at a live S3-compatible server (e.g. MinIO).
const endpoint = process.env.TEST_S3_ENDPOINT;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

async function ensureBucketExists(cfg: S3PresignConfig): Promise<void> {
  const url = new URL(cfg.endpoint);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const canonicalUri = `/${encodeURIComponent(cfg.bucket)}`;
  const payloadHash = sha256Hex("");
  const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = ["PUT", canonicalUri, "", canonicalHeaders, signedHeaders, payloadHash].join(
    "\n",
  );
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const sig = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  const res = await fetch(`${url.origin}${canonicalUri}`, {
    method: "PUT",
    headers: {
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    },
  });
  if (!res.ok && res.status !== 409) {
    throw new Error(`Failed to create bucket "${cfg.bucket}" (${res.status}): ${await res.text()}`);
  }
}

describe.skipIf(!endpoint)("S3 / MinIO live SigV4 presigner E2E", () => {
  it("uploads and downloads bytes through presigned PUT and GET URLs", async () => {
    const s3Config: S3PresignConfig = {
      endpoint: endpoint ?? "http://localhost:9000",
      region: process.env.TEST_S3_REGION ?? "us-east-1",
      bucket: process.env.TEST_S3_BUCKET ?? "lubarchy-ci-media",
      accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "minioadmin",
      secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "minioadmin",
    };

    await ensureBucketExists(s3Config);

    const repo = new InMemoryCmsRepository();
    const cms = new CmsService(repo, new PluginHost());
    const media = new MediaService(repo);
    const tenant = await cms.createTenant({ slug: "s3-test", name: "S3 Test" });

    const bodyBytes = Buffer.from("hello lubarchy s3", "utf8");
    const { asset, upload } = await media.requestUpload(
      tenant.id,
      {
        filename: "hello.txt",
        mimeType: "text/plain",
        sizeBytes: bodyBytes.byteLength,
      },
      s3Config,
    );

    const putRes = await fetch(upload.url, {
      method: upload.method,
      headers: upload.headers,
      body: bodyBytes,
    });
    expect(putRes.ok).toBe(true);

    const confirmed = await media.confirmUpload(tenant.id, asset.id);
    expect(confirmed.status).toBe("ready");

    const { downloadUrl } = await media.getAssetWithUrls(tenant.id, asset.id, s3Config);
    const getRes = await fetch(downloadUrl);
    expect(getRes.ok).toBe(true);
    expect(getRes.headers.get("content-type")).toContain("text/plain");
    expect(await getRes.text()).toBe("hello lubarchy s3");
  });
});
