export interface OfflineMutation {
  clientMutationId: string;
  action: string;
  workOrderId: number;
  payload: Record<string, unknown>;
  clientCreatedAt: string;
  companyId: number | null;
  status: 'pending' | 'conflict' | 'rejected';
  message?: string;
}
const DB_NAME = 'disponzo-offline';
const STORE = 'mutations';
let sender: ((mutations: OfflineMutation[]) => Promise<any>) | null = null;
export function setOfflineSender(fn: typeof sender) { sender = fn; }
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'clientMutationId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = fn(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function listOfflineMutations(): Promise<OfflineMutation[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await tx<OfflineMutation[]>('readonly', (s) => s.getAll() as IDBRequest<OfflineMutation[]>);
  return all.sort((a, b) => a.clientCreatedAt.localeCompare(b.clientCreatedAt));
}
export async function enqueueOfflineMutation(input: Omit<OfflineMutation, 'clientMutationId'|'clientCreatedAt'|'status'>): Promise<OfflineMutation> {
  const mutation: OfflineMutation = {
    ...input,
    clientMutationId: crypto.randomUUID(),
    clientCreatedAt: new Date().toISOString(),
    status: 'pending',
  };
  await tx('readwrite', (s) => s.put(mutation));
  window.dispatchEvent(new CustomEvent('disponzo:offline-changed'));
  return mutation;
}
export async function syncOfflineMutations(companyId: number | null): Promise<{ applied: number; pending: number }> {
  if (!sender || !navigator.onLine) return { applied: 0, pending: (await listOfflineMutations()).filter((m) => m.status === 'pending').length };
  const pending = (await listOfflineMutations()).filter((m) => m.status === 'pending' && (m.companyId == null || companyId == null || m.companyId === companyId));
  if (!pending.length) return { applied: 0, pending: 0 };
  const response = await sender(pending);
  const results = Array.isArray(response?.results) ? response.results : [];
  let applied = 0;
  for (const result of results) {
    const mutation = pending.find((m) => m.clientMutationId === result.clientMutationId);
    if (!mutation) continue;
    if (result.status === 'applied') {
      applied += 1;
      await tx('readwrite', (s) => s.delete(mutation.clientMutationId));
    } else {
      await tx('readwrite', (s) => s.put({ ...mutation, status: result.status, message: result.message }));
    }
  }
  window.dispatchEvent(new CustomEvent('disponzo:offline-changed'));
  window.dispatchEvent(new CustomEvent('disponzo:notifications-changed'));
  return { applied, pending: (await listOfflineMutations()).filter((m) => m.status === 'pending').length };
}
export function registerOfflineSync(getCompanyId: () => number | null) {
  const run = () => { void syncOfflineMutations(getCompanyId()).catch(() => undefined); };
  window.addEventListener('online', run);
  window.setTimeout(run, 1500);
  return () => window.removeEventListener('online', run);
}
