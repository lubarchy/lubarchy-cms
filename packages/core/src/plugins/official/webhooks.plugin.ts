import { createHmac, timingSafeEqual } from "node:crypto";
import { definePlugin, z, type HookContext } from "@lubarchy/plugin-sdk";

export const WEBHOOK_EVENTS = [
  "entry.created",
  "entry.updated",
  "entry.published",
  "entry.deleted",
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

export const WebhookEndpointConfigSchema = z.object({
  id: z.string().min(1),
  url: z.string().url(),
  secret: z.string().min(16),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  enabled: z.boolean().default(true),
});

export type WebhookEndpointConfig = z.infer<typeof WebhookEndpointConfigSchema>;

export const WebhooksPluginSettingsSchema = z.object({
  endpoints: z.array(WebhookEndpointConfigSchema).default([]),
});

export interface WebhookDeliveryLogEntry {
  tenantId: string;
  endpointId: string;
  url: string;
  event: WebhookEventName;
  attempts: number;
  ok: boolean;
  lastStatus: number | null;
  error: string | null;
  timestamp: Date;
}

export type WebhookTransport = (
  url: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
  },
) => Promise<{ ok: boolean; status: number }>;

export function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSec: number = Math.floor(Date.now() / 1000),
): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  header: string,
  secret: string,
): boolean {
  const parts = new Map(
    header.split(",").map((segment) => {
      const idx = segment.indexOf("=");
      return idx === -1
        ? [segment.trim(), ""]
        : [segment.slice(0, idx).trim(), segment.slice(idx + 1).trim()];
    }),
  );
  const ts = parts.get("t");
  const sig = parts.get("v1");
  if (!ts || !sig) return false;

  const expected = createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");
  const expectedBuf = Buffer.from(expected, "hex");
  let providedBuf: Buffer;
  try {
    providedBuf = Buffer.from(sig, "hex");
  } catch {
    return false;
  }

  return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
}

const defaultTransport: WebhookTransport = async (url, init) => {
  const res = await fetch(url, init);
  return { ok: res.ok, status: res.status };
};

export class WebhookDispatcher {
  private readonly logs: WebhookDeliveryLogEntry[] = [];

  constructor(private readonly transport: WebhookTransport = defaultTransport) {}

  getDeliveryLogs(tenantId?: string): readonly WebhookDeliveryLogEntry[] {
    if (!tenantId) return [...this.logs];
    return this.logs.filter((entry) => entry.tenantId === tenantId);
  }

  async dispatchWithRetry(
    tenantId: string,
    endpoint: WebhookEndpointConfig,
    event: WebhookEventName,
    data: Record<string, unknown>,
    options?: { maxAttempts?: number; baseDelayMs?: number },
  ): Promise<WebhookDeliveryLogEntry> {
    const maxAttempts = options?.maxAttempts ?? 3;
    const baseDelayMs = options?.baseDelayMs ?? 10;
    const rawBody = JSON.stringify({
      event,
      tenantId,
      timestamp: new Date().toISOString(),
      data,
    });

    let lastStatus: number | null = null;
    let lastError: string | null = null;
    let ok = false;
    let attempts = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts = attempt;
      try {
        const signature = signWebhookPayload(rawBody, endpoint.secret);
        const result = await this.transport(endpoint.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Lubarchy-Event": event,
            "X-Lubarchy-Signature": signature,
          },
          body: rawBody,
        });
        lastStatus = result.status;
        if (result.ok) {
          ok = true;
          lastError = null;
          break;
        }
        lastError = `HTTP ${result.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Network error";
      }

      if (attempt < maxAttempts && baseDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)));
      }
    }

    const logEntry: WebhookDeliveryLogEntry = {
      tenantId,
      endpointId: endpoint.id,
      url: endpoint.url,
      event,
      attempts,
      ok,
      lastStatus,
      error: lastError,
      timestamp: new Date(),
    };
    this.logs.push(logEntry);
    return logEntry;
  }
}

export function createWebhooksPlugin(options: {
  dispatcher: WebhookDispatcher;
  getSettings: (tenantId: string) => Promise<Record<string, unknown>>;
  retry?: { maxAttempts?: number; baseDelayMs?: number };
}) {
  async function emit(event: WebhookEventName, ctx: HookContext): Promise<void> {
    const rawSettings = await options.getSettings(ctx.tenantId);
    const parsed = WebhooksPluginSettingsSchema.safeParse(rawSettings);
    if (!parsed.success) return;

    const matching = parsed.data.endpoints.filter(
      (endpoint) => endpoint.enabled && endpoint.events.includes(event),
    );
    for (const endpoint of matching) {
      await options.dispatcher.dispatchWithRetry(
        ctx.tenantId,
        endpoint,
        event,
        {
          contentTypeSlug: ctx.contentTypeSlug,
          actorId: ctx.actorId,
          payload: ctx.payload,
        },
        options.retry,
      );
    }
  }

  return definePlugin({
    id: "webhooks",
    name: "Webhooks Dispatcher",
    version: "0.1.0",
    description: "HMAC-signed event webhooks with exponential backoff retry and delivery log.",
    settingsSchema: WebhooksPluginSettingsSchema,
    adminSlots: [
      {
        slot: "settings.tab",
        id: "webhooks-settings",
        label: "Webhooks",
        order: 40,
      },
    ],
    permissions: [
      {
        key: "plugin:webhooks:manage",
        description: "Configure webhook endpoints and secrets",
      },
    ],
    hooks: {
      afterCreate: (ctx) => emit("entry.created", ctx),
      afterUpdate: (ctx) => emit("entry.updated", ctx),
      afterPublish: (ctx) => emit("entry.published", ctx),
      afterDelete: (ctx) => emit("entry.deleted", ctx),
    },
  });
}
