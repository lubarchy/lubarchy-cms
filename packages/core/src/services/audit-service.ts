import type {
  AuditLogRecord,
  CmsRepository,
  CreateAuditLogInput,
  ListAuditLogsFilter,
} from "../repositories/cms-repository.js";

export class AuditService {
  constructor(private readonly repo: CmsRepository) {}

  async record(tenantId: string, input: CreateAuditLogInput): Promise<AuditLogRecord> {
    return this.repo.createAuditLog(tenantId, input);
  }

  async list(tenantId: string, filter?: ListAuditLogsFilter): Promise<AuditLogRecord[]> {
    const limit = Math.min(200, Math.max(1, filter?.limit ?? 50));
    const offset = Math.max(0, filter?.offset ?? 0);
    return this.repo.listAuditLogs(tenantId, {
      action: filter?.action,
      resourceType: filter?.resourceType,
      actorId: filter?.actorId,
      limit,
      offset,
    });
  }
}
