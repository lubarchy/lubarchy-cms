import { createHash, randomBytes } from "node:crypto";

export const API_KEY_BASE_SCOPES = [
  "delivery:read",
  "content:read",
  "content:write",
  "media:read",
  "media:write",
  "plugins:manage",
  "*",
] as const;

const BASE_SCOPE_SET = new Set<string>(API_KEY_BASE_SCOPES);
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf8").digest("hex");
}

export function generateRawApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const prefix = randomBytes(6).toString("hex");
  const secret = randomBytes(24).toString("hex");
  const rawKey = `lbcms_${prefix}_${secret}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 18),
    keyHash: hashApiKey(rawKey),
  };
}

export function isValidApiKeyScope(scope: string): boolean {
  if (scope === "*") return true;
  if (BASE_SCOPE_SET.has(scope)) return true;

  const parts = scope.split(":");
  if (parts.length !== 3) return false;
  const baseScope = `${parts[0]}:${parts[1]}`;
  const slug = parts[2] ?? "";
  return baseScope !== "*" && BASE_SCOPE_SET.has(baseScope) && SLUG_PATTERN.test(slug);
}

export function hasApiKeyScope(
  grantedScopes: readonly string[],
  requiredScope: string,
  resourceSlug?: string,
): boolean {
  if (grantedScopes.includes("*")) return true;
  if (grantedScopes.includes(requiredScope)) return true;
  if (resourceSlug && grantedScopes.includes(`${requiredScope}:${resourceSlug}`)) {
    return true;
  }
  return false;
}
