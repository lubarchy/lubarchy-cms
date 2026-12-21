import { createHash, createHmac } from "node:crypto";
import type { MediaFocalPoint } from "../db/schema/media.js";
import { CoreValidationError } from "../errors.js";

export interface S3PresignConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface PresignRequest extends S3PresignConfig {
  method: "PUT" | "GET";
  key: string;
  contentType?: string;
  expiresInSeconds?: number;
  now?: Date;
}

export interface PresignedUrlResult {
  url: string;
  method: "PUT" | "GET";
  headers: Record<string, string>;
  expiresAt: Date;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeS3Path(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function buildTenantStorageKey(
  tenantId: string,
  assetId: string,
  filename: string,
): string {
  const basename = filename.split(/[/\\]/).pop() ?? "";
  const sanitized = basename
    .replaceAll("..", "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+/, "")
    .slice(0, 160);
  const safeName = sanitized.length > 0 ? sanitized : "file";
  return `tenants/${tenantId}/${assetId}/${safeName}`;
}

export function presignS3Url(req: PresignRequest): PresignedUrlResult {
  const expiresInSeconds = req.expiresInSeconds ?? 900;
  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > 604800
  ) {
    throw new CoreValidationError("expiresInSeconds must be an integer between 1 and 604800");
  }

  if (!req.key || req.key.startsWith("/") || req.key.includes("..")) {
    throw new CoreValidationError(`Invalid S3 object key "${req.key}"`);
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(req.endpoint);
  } catch {
    throw new CoreValidationError(`Invalid S3 endpoint URL "${req.endpoint}"`);
  }

  const now = req.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const credentialScope = `${dateStamp}/${req.region}/s3/aws4_request`;
  const credential = `${req.accessKeyId}/${credentialScope}`;

  const basePath = endpointUrl.pathname.replace(/\/+$/, "");
  const canonicalUri = `${basePath}/${encodeRfc3986(req.bucket)}/${encodeS3Path(req.key)}`;

  const headers: Record<string, string> = {};
  const canonicalHeaderEntries: Array<[string, string]> = [["host", endpointUrl.host]];

  if (req.method === "PUT" && req.contentType) {
    headers["Content-Type"] = req.contentType;
    canonicalHeaderEntries.push(["content-type", req.contentType.trim()]);
  }

  canonicalHeaderEntries.sort(([a], [b]) => a.localeCompare(b));
  const signedHeaders = canonicalHeaderEntries.map(([name]) => name).join(";");
  const canonicalHeaders = canonicalHeaderEntries
    .map(([name, value]) => `${name}:${value}\n`)
    .join("");

  const queryParams: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", credential],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresInSeconds)],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  queryParams.sort(([a], [b]) => a.localeCompare(b));

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalRequest = [
    req.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${req.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, req.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  const url = `${endpointUrl.origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  return {
    url,
    method: req.method,
    headers,
    expiresAt: new Date(now.getTime() + expiresInSeconds * 1000),
  };
}

export function buildMediaTransformUrl(
  baseUrl: string,
  storageKey: string,
  opts?: {
    width?: number;
    height?: number;
    format?: "webp" | "avif" | "jpeg" | "png";
    quality?: number;
    focalPoint?: MediaFocalPoint | null;
  },
): string {
  const trimmedBase = baseUrl.replace(/\/+$/, "");
  const cleanKey = storageKey.replace(/^\/+/, "");
  const params = new URLSearchParams();

  if (opts?.width !== undefined) params.set("w", String(Math.round(opts.width)));
  if (opts?.height !== undefined) params.set("h", String(Math.round(opts.height)));
  if (opts?.format) params.set("format", opts.format);
  if (opts?.quality !== undefined) params.set("q", String(Math.round(opts.quality)));
  if (opts?.focalPoint) {
    params.set("fp", `${opts.focalPoint.x},${opts.focalPoint.y}`);
  }

  const qs = params.toString();
  return `${trimmedBase}/${encodeS3Path(cleanKey)}${qs ? `?${qs}` : ""}`;
}
