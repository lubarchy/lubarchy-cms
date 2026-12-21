import type { S3PresignConfig } from "@lubarchy/core";

export function getS3Config(): S3PresignConfig {
  const endpoint = process.env.S3_ENDPOINT;
  const region = process.env.S3_REGION;
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

  if (endpoint && region && bucket && accessKeyId && secretAccessKey) {
    return { endpoint, region, bucket, accessKeyId, secretAccessKey };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required in production",
    );
  }

  return {
    endpoint: endpoint ?? "http://localhost:9000",
    region: region ?? "us-east-1",
    bucket: bucket ?? "lubarchy-media",
    accessKeyId: accessKeyId ?? "minioadmin",
    secretAccessKey: secretAccessKey ?? "minioadmin",
  };
}
