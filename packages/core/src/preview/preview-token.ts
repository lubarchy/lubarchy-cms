import { createHmac, timingSafeEqual } from "node:crypto";
import { CoreValidationError } from "../errors.js";

export interface PreviewTokenPayload {
  tenantSlug: string;
  contentTypeSlug: string;
  entryId: string;
  exp: number;
}

export function signPreviewToken(
  payload: Omit<PreviewTokenPayload, "exp">,
  secret: string,
  ttlSeconds = 900,
  nowMs: number = Date.now(),
): { token: string; expiresAt: Date } {
  if (secret.length < 16) {
    throw new CoreValidationError("Preview token secret must be at least 16 characters");
  }
  if (!Number.isFinite(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86400) {
    throw new CoreValidationError("Preview token ttlSeconds must be between 1 and 86400");
  }

  const exp = Math.floor(nowMs / 1000) + Math.floor(ttlSeconds);
  const fullPayload: PreviewTokenPayload = { ...payload, exp };
  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(encoded).digest("base64url");

  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000),
  };
}

export function verifyPreviewToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): PreviewTokenPayload {
  if (typeof token !== "string" || token.length === 0) {
    throw new CoreValidationError("Preview token is required");
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new CoreValidationError("Malformed preview token");
  }
  const [encoded, signature] = parts;

  const expectedSig = createHmac("sha256", secret).update(encoded).digest();
  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(signature, "base64url");
  } catch {
    throw new CoreValidationError("Malformed preview token signature");
  }

  if (expectedSig.length !== providedSig.length || !timingSafeEqual(expectedSig, providedSig)) {
    throw new CoreValidationError("Invalid preview token signature");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    throw new CoreValidationError("Malformed preview token payload");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new CoreValidationError("Malformed preview token payload");
  }

  const candidate = parsed as Record<string, unknown>;
  if (
    typeof candidate.tenantSlug !== "string" ||
    candidate.tenantSlug.length === 0 ||
    typeof candidate.contentTypeSlug !== "string" ||
    candidate.contentTypeSlug.length === 0 ||
    typeof candidate.entryId !== "string" ||
    candidate.entryId.length === 0 ||
    typeof candidate.exp !== "number" ||
    !Number.isFinite(candidate.exp)
  ) {
    throw new CoreValidationError("Invalid preview token claims");
  }

  if (candidate.exp * 1000 <= nowMs) {
    throw new CoreValidationError("Preview token expired");
  }

  return {
    tenantSlug: candidate.tenantSlug,
    contentTypeSlug: candidate.contentTypeSlug,
    entryId: candidate.entryId,
    exp: candidate.exp,
  };
}
