import crypto from 'node:crypto';
import { nextId, saveDb } from './db.ts';
import type { ApiScope, DatabaseState, WebhookEvent } from './types.ts';

export const API_SCOPES: ApiScope[] = [
  'assets:read', 'work_orders:read', 'work_orders:create',
  'parts:read', 'preventives:read', 'reliability:read',
];
export const WEBHOOK_EVENTS: WebhookEvent[] = [
  'work_order.created', 'work_order.completed', 'preventive.due', 'stock.low',
];

export const hashSecret = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export function timingSafeEqualText(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export function createApiKeyValue(): { value: string; prefix: string; keyHash: string } {
  const value = `dsp_live_${crypto.randomBytes(32).toString('base64url')}`;
  return { value, prefix: value.slice(0, 17), keyHash: hashSecret(value) };
}
export function createWebhookSecret(): { value: string; secretHash: string } {
  const value = `whsec_${crypto.randomBytes(32).toString('base64url')}`;
  return { value, secretHash: hashSecret(value) };
}
export function signWebhookPayload(secretHash: string, timestamp: string, body: string): string {
  return crypto.createHmac('sha256', secretHash).update(`${timestamp}.${body}`).digest('hex');
}
export function validWebhookUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol)) return null;
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (['localhost', '127.0.0.1', '::1'].includes(host) && process.env.NODE_ENV === 'production') return null;
    return url;
  } catch { return null; }
}

type FetchLike = typeof fetch;
let fetchImpl: FetchLike = fetch;
export function setWebhookFetchForTests(fn: FetchLike | null): void { fetchImpl = fn ?? fetch; }

/** Registra entregas e tenta enviar sem bloquear a operação principal. */
export function emitWebhook(
  db: DatabaseState,
  companyId: number,
  event: WebhookEvent,
  data: Record<string, unknown>,
): void {
  const endpoints = db.webhookEndpoints.filter((e) =>
    !e.deletedAt && e.companyId === companyId && e.active && e.events.includes(event));
  if (!endpoints.length) return;
  const eventId = crypto.randomUUID();
  const occurredAt = new Date().toISOString();
  for (const endpoint of endpoints) {
    const delivery = {
      id: nextId(db.webhookDeliveries), companyId, endpointId: endpoint.id, event, eventId,
      status: 'pending' as const, attempts: 0, responseStatus: null, error: null,
      payload: { id: eventId, event, occurredAt, companyId, data },
      createdAt: occurredAt, deliveredAt: null, deletedAt: null,
    };
    db.webhookDeliveries.push(delivery);
    void deliverWebhook(db, delivery.id).catch(() => undefined);
  }
}

export async function deliverWebhook(db: DatabaseState, deliveryId: number): Promise<void> {
  const delivery = db.webhookDeliveries.find((d) => d.id === deliveryId && !d.deletedAt);
  if (!delivery || delivery.status === 'delivered') return;
  const endpoint = db.webhookEndpoints.find((e) =>
    e.id === delivery.endpointId && e.companyId === delivery.companyId && !e.deletedAt && e.active);
  if (!endpoint) {
    delivery.status = 'failed'; delivery.error = 'Endpoint inativo ou removido.'; saveDb(); return;
  }
  const body = JSON.stringify(delivery.payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  delivery.attempts += 1;
  try {
    const response = await fetchImpl(endpoint.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Disponzo-Event': delivery.event,
        'X-Disponzo-Event-Id': delivery.eventId,
        'X-Disponzo-Timestamp': timestamp,
        'X-Disponzo-Signature': `sha256=${signWebhookPayload(endpoint.secretHash, timestamp, body)}`,
      },
      body,
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    delivery.responseStatus = response.status;
    endpoint.lastDeliveryAt = new Date().toISOString();
    endpoint.lastStatus = response.status;
    if (response.ok) {
      delivery.status = 'delivered'; delivery.deliveredAt = endpoint.lastDeliveryAt; delivery.error = null;
    } else {
      delivery.status = 'failed'; delivery.error = `HTTP ${response.status}`;
    }
  } catch (error) {
    delivery.status = 'failed';
    delivery.error = error instanceof Error ? error.message.slice(0, 300) : 'Falha de rede.';
    endpoint.lastDeliveryAt = new Date().toISOString(); endpoint.lastStatus = null;
  }
  saveDb();
}
