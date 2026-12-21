import { generateRawApiKey, hasApiKeyScope, hashApiKey, isValidApiKeyScope } from "../auth/api-keys.js";
import {
  CoreForbiddenError,
  CoreNotFoundError,
  CoreUnauthorizedError,
  CoreValidationError,
} from "../errors.js";
import type { ApiKeyRecord, CmsRepository } from "../repositories/cms-repository.js";

export type PublicApiKeyView = Omit<ApiKeyRecord, "keyHash">;

function toPublicView(record: ApiKeyRecord): PublicApiKeyView {
  const { keyHash: _redacted, ...publicFields } = record;
  return publicFields;
}

export class ApiKeyService {
  constructor(private readonly repo: CmsRepository) {}

  async createKey(
    tenantId: string,
    input: {
      name: string;
      scopes: string[];
      expiresAt?: string | Date | null;
    },
  ): Promise<{ apiKey: PublicApiKeyView; rawKey: string }> {
    const name = input.name?.trim() ?? "";
    if (name.length < 1 || name.length > 100) {
      throw new CoreValidationError("API key name must be 1-100 characters");
    }

    if (!Array.isArray(input.scopes) || input.scopes.length === 0) {
      throw new CoreValidationError("At least one API key scope is required");
    }

    const normalizedScopes = Array.from(new Set(input.scopes.map((s) => s.trim()).filter(Boolean)));
    for (const scope of normalizedScopes) {
      if (!isValidApiKeyScope(scope)) {
        throw new CoreValidationError(`Invalid API key scope "${scope}"`);
      }
    }

    let expiresAt: Date | null = null;
    if (input.expiresAt !== undefined && input.expiresAt !== null && input.expiresAt !== "") {
      expiresAt = input.expiresAt instanceof Date ? input.expiresAt : new Date(input.expiresAt);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        throw new CoreValidationError("API key expiresAt must be a future timestamp");
      }
    }

    const { rawKey, keyPrefix, keyHash } = generateRawApiKey();
    const record = await this.repo.createApiKey(tenantId, {
      name,
      keyPrefix,
      keyHash,
      scopes: normalizedScopes,
      expiresAt,
    });

    return {
      apiKey: toPublicView(record),
      rawKey,
    };
  }

  async listKeys(tenantId: string): Promise<PublicApiKeyView[]> {
    const rows = await this.repo.listApiKeys(tenantId);
    return rows.map(toPublicView);
  }

  async revokeKey(tenantId: string, apiKeyId: string): Promise<void> {
    const deleted = await this.repo.deleteApiKey(tenantId, apiKeyId);
    if (!deleted) {
      throw new CoreNotFoundError(`API key "${apiKeyId}" not found`);
    }
  }

  async authenticateKey(
    rawKey: string | null | undefined,
    tenantId: string,
    requiredScope: string,
    resourceSlug?: string,
  ): Promise<PublicApiKeyView> {
    if (!rawKey || !rawKey.trim().startsWith("lbcms_")) {
      throw new CoreUnauthorizedError("Missing or invalid API key");
    }

    const record = await this.repo.getApiKeyByHash(hashApiKey(rawKey.trim()));
    if (!record || record.tenantId !== tenantId) {
      throw new CoreUnauthorizedError("Invalid API key");
    }

    if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
      throw new CoreUnauthorizedError("API key expired");
    }

    if (!hasApiKeyScope(record.scopes, requiredScope, resourceSlug)) {
      const target = resourceSlug ? `${requiredScope}:${resourceSlug}` : requiredScope;
      throw new CoreForbiddenError(`API key lacks required scope "${target}"`);
    }

    await this.repo.touchApiKeyLastUsed(record.id, new Date());
    return toPublicView(record);
  }
}
