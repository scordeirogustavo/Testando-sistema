import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { closeDb, flushDb, getDb, initDb } from './db.ts';
import { loadState, type PoolLike, type Queryable } from './persistence.ts';
import { createApiRouter, resetLoginRateLimitForTests } from './routes.ts';

process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-chars';
process.env.DEMO_MODE = 'true';
delete process.env.NODE_ENV;

function pglitePool(pg: PGlite): PoolLike {
  const client: Queryable = {
    query: async (text: string, params?: unknown[]) => {
      if (!params || params.length === 0) {
        const results = await pg.exec(text);
        return { rows: (results.at(-1)?.rows ?? []) as never[] };
      }
      const result = await pg.query(text, params as never[]);
      return { rows: result.rows as never[] };
    },
    release: () => undefined,
  };
  return { connect: async () => client, end: async () => { await pg.close(); } };
}

test('PostgreSQL persistence, DEMO_MODE, rate limit and tenant isolation A vs B', async (t) => {
  const pg = new PGlite();
  const pool = pglitePool(pg);
  await initDb({ pool, demoMode: true });
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  const server = app.listen(0);
  t.after(async () => {
    server.close();
    await closeDb();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api`;
  const call = async (path: string, options: RequestInit = {}, token?: string) => {
    const res = await fetch(`${base}${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    });
    const text = await res.text(); let body: Record<string, any> = {}; try { body = JSON.parse(text); } catch { body = { raw: text }; } return { status: res.status, body };
  };

  const status = await call('/auth/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.demoMode, true);
  assert.ok(status.body.demoAccounts.length > 0);

  const weak = await call('/auth/bootstrap', {
    method: 'POST', body: JSON.stringify({ password: 'fraca' }),
  });
  assert.equal(weak.status, 400);

  const boot = await call('/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ password: 'SenhaForte123', syncDemoUsers: true }),
  });
  assert.equal(boot.status, 200, JSON.stringify(boot.body));

  const login = async (email: string) => {
    const companyCode = email.includes('courosul') ? 'COUROSUL' : 'CALCBRASIL';
    const res = await call('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ companyCode, identifier: email, password: 'SenhaForte123' }),
    });
    assert.equal(res.status, 200, `${email}: ${JSON.stringify(res.body)}`);
    return res.body.token as string;
  };
  const tokenA = await login('admin@calcadosbrasil.com.br');
  const tokenB = await login('admin@courosul.com.br');

  const assetsA = await call('/assets', {}, tokenA);
  const assetsB = await call('/assets', {}, tokenB);
  assert.equal(assetsA.status, 200);
  assert.equal(assetsB.status, 200);
  const listA = assetsA.body.assets ?? assetsA.body.items ?? [];
  const listB = assetsB.body.assets ?? assetsB.body.items ?? [];
  assert.ok(listA.length > 0 && listA.every((a: any) => a.companyId === 1));
  assert.ok(listB.length > 0 && listB.every((a: any) => a.companyId === 2));
  const assetB = listB[0];

  assert.equal((await call(`/assets/${assetB.id}/dossier`, {}, tokenA)).status, 404);
  assert.equal((await call(`/assets/${assetB.id}`, { method: 'PUT', body: JSON.stringify({ name: 'invadido' }) }, tokenA)).status, 404);
  assert.equal((await call(`/assets/${assetB.id}`, { method: 'DELETE' }, tokenA)).status, 404);

  const db = getDb();
  const other = (rows: Array<{ id: number; companyId?: number; deletedAt?: string | null }>) =>
    rows.find((r) => r.companyId === 2 && !r.deletedAt);
  const woB = db.workOrders.find((r) => r.companyId === 2 && !r.deletedAt);
  const partB = other(db.parts);
  const purchaseB = other(db.purchaseRequests);
  const analysisB = other(db.failureAnalyses);
  const tagB = other(db.tpmTags);
  if (woB) assert.equal((await call(`/work-orders/${woB.id}`, { method: 'PUT', body: '{}' }, tokenA)).status, 404);
  if (partB) assert.equal((await call(`/parts/${partB.id}`, { method: 'PUT', body: '{}' }, tokenA)).status, 404);
  if (purchaseB) assert.equal((await call(`/purchases/${purchaseB.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'cotacao' }) }, tokenA)).status, 404);
  if (analysisB) assert.equal((await call(`/reliability/analyses/${analysisB.id}`, { method: 'PUT', body: '{}' }, tokenA)).status, 404);
  if (tagB) assert.equal((await call(`/tpm/tags/${tagB.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolvida' }) }, tokenA)).status, 404);

  const createdPart = await call('/parts', {
    method: 'POST',
    body: JSON.stringify({ code: 'TESTE-PG-1', description: 'Peça teste PostgreSQL' }),
  }, tokenA);
  assert.equal(createdPart.status, 201, JSON.stringify(createdPart.body));
  assert.equal(createdPart.body.part.companyId, 1);
  await flushDb();
  const client = await pool.connect();
  const reloaded = await loadState(client);
  assert.ok(reloaded?.parts.some((p) => p.code === 'TESTE-PG-1' && p.companyId === 1));
  const fk = await client.query(
    `SELECT conname FROM pg_constraint WHERE conrelid = 'parts'::regclass AND contype = 'f'`,
  );
  assert.ok(fk.rows.length > 0, 'parts deve ter FK para companies');

  // DEMO_MODE=false: no demo list and demo users cannot log in.
  process.env.DEMO_MODE = 'false';
  const prodStatus = await call('/auth/status');
  assert.deepEqual(prodStatus.body.demoAccounts, []);
  assert.equal(prodStatus.body.demoMode, false);
  const demoLogin = await call('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ companyCode: 'COUROSUL', identifier: 'admin@courosul.com.br', password: 'SenhaForte123' }),
  });
  assert.equal(demoLogin.status, 401);
  const ownerLogin = await call('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'dono@disponzo.com.br', password: 'SenhaForte123' }),
  });
  assert.equal(ownerLogin.status, 200);

  // Rate limit: 5 failures lock the e-mail; the 6th attempt is 429.
  resetLoginRateLimitForTests();
  for (let i = 0; i < 5; i++) {
    const res = await call('/auth/login', {
      method: 'POST', body: JSON.stringify({ email: 'ninguem@teste.com', password: 'errada123' }),
    });
    assert.equal(res.status, 401);
  }
  const locked = await call('/auth/login', {
    method: 'POST', body: JSON.stringify({ email: 'ninguem@teste.com', password: 'errada123' }),
  });
  assert.equal(locked.status, 429);
});
