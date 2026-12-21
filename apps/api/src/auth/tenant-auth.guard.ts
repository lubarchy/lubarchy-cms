import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  CoreUnauthorizedError,
  type ApiKeyService,
  type CmsService,
  type RbacActor,
  type RbacService,
  type SessionService,
  type TenantRecord,
} from "@lubarchy/core";
import type { FastifyRequest } from "fastify";
import {
  API_KEY_SERVICE,
  CMS_SERVICE,
  RBAC_SERVICE,
  SESSION_SERVICE,
} from "../cms/cms.module.js";
import { getPreviewSecret } from "../preview/preview-secret.js";
import { REQUIRED_PERMISSION } from "./require-permission.decorator.js";

export type AuthenticatedRequest = FastifyRequest & {
  cmsTenant?: TenantRecord;
  cmsActor?: RbacActor;
};

function extractApiKey(req: FastifyRequest): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const xApiKey = req.headers["x-api-key"];
  if (typeof xApiKey === "string") {
    return xApiKey.trim();
  }
  return null;
}

@Injectable()
export class TenantAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CMS_SERVICE) private readonly cms: CmsService,
    @Inject(API_KEY_SERVICE) private readonly apiKeys: ApiKeyService,
    @Inject(RBAC_SERVICE) private readonly rbac: RbacService,
    @Inject(SESSION_SERVICE) private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredAction = this.reflector.getAllAndOverride<string | undefined>(
      REQUIRED_PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredAction) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const tenantSlug = params.tenantSlug;
    if (!tenantSlug) return true;

    const tenant = await this.cms.getTenantBySlug(tenantSlug);
    req.cmsTenant = tenant;

    const contentTypeSlug = params.contentTypeSlug ?? params.slug;
    const query = (req.query ?? {}) as Record<string, unknown>;
    const locale = typeof query.locale === "string" ? query.locale : undefined;
    const customRoleHeader = req.headers["x-custom-role"];
    const customRoleSlug =
      typeof customRoleHeader === "string" && customRoleHeader.trim().length > 0
        ? customRoleHeader.trim()
        : undefined;

    // 1. Scoped API key
    const rawApiKey = extractApiKey(req);
    if (rawApiKey) {
      const apiKey = await this.apiKeys.authenticateKey(
        rawApiKey,
        tenant.id,
        requiredAction,
        contentTypeSlug,
      );
      req.cmsActor = { type: "api_key", id: apiKey.id, scopes: apiKey.scopes };
      return true;
    }

    // 2. Signed Better Auth session cookie verified against DB session table
    const session = await this.sessions.verifySessionCookie(
      req.headers.cookie,
      getPreviewSecret(),
    );
    if (session) {
      const actor: RbacActor = {
        type: "user",
        id: session.userId,
        customRoleSlug,
      };
      await this.rbac.assertPermission(tenant.id, actor, {
        action: requiredAction,
        contentTypeSlug,
        locale,
      });
      req.cmsActor = actor;
      return true;
    }

    // 3. Dev/test-only header shortcut (strictly disabled in production)
    if (process.env.NODE_ENV !== "production") {
      const userIdHeader = req.headers["x-user-id"];
      if (typeof userIdHeader === "string" && userIdHeader.trim().length > 0) {
        const actor: RbacActor = {
          type: "user",
          id: userIdHeader.trim(),
          customRoleSlug,
        };
        await this.rbac.assertPermission(tenant.id, actor, {
          action: requiredAction,
          contentTypeSlug,
          locale,
        });
        req.cmsActor = actor;
        return true;
      }
    }

    if (process.env.NODE_ENV === "production" || process.env.RBAC_ENFORCE === "true") {
      throw new CoreUnauthorizedError("Authentication required");
    }

    // shortcut: local dev/test without auth headers defaults to system actor; set RBAC_ENFORCE=true to require credentials.
    req.cmsActor = { type: "system", id: "local-dev" };
    return true;
  }
}

export function getActorInfo(req: AuthenticatedRequest): {
  actorId: string | null;
  actorType: "user" | "api_key" | "system";
  actor: RbacActor;
} {
  const actor: RbacActor = req.cmsActor ?? { type: "system", id: "local-dev" };
  return {
    actorId: actor.id,
    actorType: actor.type,
    actor,
  };
}
