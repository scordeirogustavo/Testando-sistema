import type { ProfileSlug } from './types.ts';
import { enqueueOfflineMutation, setOfflineSender } from './offline.ts';

export interface BlockedAccountInfo {
  blockedReason: 'inadimplente' | 'suspensa' | 'cancelada';
  companyName?: string;
  overdueAmount?: number;
  overdueCount?: number;
  message: string;
}

export class ApiError extends Error {
  status: number;
  blockedInfo?: BlockedAccountInfo;
  code?: string;
  configurationPending?: boolean;
  missing?: string[];
  constructor(message: string, status: number, blockedInfo?: BlockedAccountInfo) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.blockedInfo = blockedInfo;
  }
}

let authToken: string | null = null;
let simulatedProfileSlug: ProfileSlug | null = null;
let selectedCompanyId: number | null = null;
let onUnauthorizedCallback: (() => void) | null = null;
let onBlockedCallback: ((info: BlockedAccountInfo) => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setSimulatedProfile(slug: ProfileSlug | null) {
  simulatedProfileSlug = slug;
}

export function setSelectedCompanyId(companyId: number | null) {
  selectedCompanyId = companyId;
}

export function getSelectedCompanyId(): number | null {
  return selectedCompanyId;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorizedCallback = fn;
}

export function setBlockedHandler(fn: ((info: BlockedAccountInfo) => void) | null) {
  onBlockedCallback = fn;
}

setOfflineSender(async (mutations) => apiRequest('/offline/sync', {
  method: 'POST', body: JSON.stringify({ mutations }),
}));

function offlineMutationFor(path: string, init: RequestInit) {
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'GET' || typeof init.body !== 'string') return null;
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(init.body); } catch { return null; }
  let match = path.match(/^\/work-orders\/(\d+)\/execution$/);
  if (match) return { action: `execution.${String(payload.action || '')}`, workOrderId: Number(match[1]), payload };
  match = path.match(/^\/work-orders\/(\d+)\/checklist\/(\d+)$/);
  if (match) return { action: 'checklist', workOrderId: Number(match[1]), payload: { ...payload, itemId: Number(match[2]) } };
  match = path.match(/^\/work-orders\/(\d+)\/photos$/);
  if (match) return { action: 'photo', workOrderId: Number(match[1]), payload };
  match = path.match(/^\/work-orders\/(\d+)\/report$/);
  if (match) return { action: 'report', workOrderId: Number(match[1]), payload };
  return null;
}
async function queueOffline(path: string, init: RequestInit) {
  const mutation = offlineMutationFor(path, init);
  if (!mutation) return null;
  const queued = await enqueueOfflineMutation({ ...mutation, companyId: selectedCompanyId });
  return { offlineQueued: true, clientMutationId: queued.clientMutationId,
    message: 'Sem conexão: ação guardada neste aparelho e será sincronizada ao reconectar.' };
}

export async function apiRequest<T = unknown>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (simulatedProfileSlug) {
    headers.set('X-Simulate-Profile', simulatedProfileSlug);
  }
  if (selectedCompanyId !== null) {
    headers.set('x-company-id', String(selectedCompanyId));
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const queued = await queueOffline(path, init);
    if (queued) return queued as T;
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, headers });
  } catch (error) {
    const queued = await queueOffline(path, init).catch(() => null);
    if (queued) return queued as T;
    throw error;
  }

  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/bootstrap') {
    if (onUnauthorizedCallback) onUnauthorizedCallback();
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Erro inesperado na comunicação com o servidor.' };
  }

  if (!res.ok) {
    const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const errMsg =
      (typeof obj.error === 'string' ? obj.error : null) ||
      `Erro ${res.status} ao processar requisição.`;

    let blockedInfo: BlockedAccountInfo | undefined;
    if (
      res.status === 403 &&
      (obj.blockedReason === 'inadimplente' ||
        obj.blockedReason === 'suspensa' ||
        obj.blockedReason === 'cancelada')
    ) {
      blockedInfo = {
        blockedReason: obj.blockedReason,
        companyName: typeof obj.companyName === 'string' ? obj.companyName : undefined,
        overdueAmount: typeof obj.overdueAmount === 'number' ? obj.overdueAmount : undefined,
        overdueCount: typeof obj.overdueCount === 'number' ? obj.overdueCount : undefined,
        message: errMsg,
      };
      if (path !== '/auth/login' && onBlockedCallback) {
        onBlockedCallback(blockedInfo);
      }
    }

    throw new ApiError(errMsg, res.status, blockedInfo);
  }

  const method = (init.method || 'GET').toUpperCase();
  if (
    method !== 'GET' &&
    !path.startsWith('/notifications/') &&
    !path.startsWith('/owner/notifications/') &&
    typeof window !== 'undefined'
  ) {
    window.dispatchEvent(new CustomEvent('disponzo:notifications-changed'));
  }

  return data as T;
}
