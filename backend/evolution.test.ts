import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { createDisponzoApp } from './app.ts';
import { pendingConfiguration } from './config.ts';
import { buildSeedDatabase, getDb, setDbForTests } from './db.ts';
import { hashSecret, setWebhookFetchForTests } from './integrations.ts';
import { buildReliabilityPanel } from './reliabilityPanel.ts';
import { createApiRouter, resetLoginRateLimitForTests } from './routes.ts';

process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-trinta-e-dois-caracteres';
process.env.DEMO_MODE = 'true';
delete process.env.NODE_ENV;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

async function serve(app: express.Express) {
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, base: `http://127.0.0.1:${address.port}` };
}

test('configuração pendente bloqueia API sem login, dados ou segredos', async (t) => {
  assert.deepEqual(pendingConfiguration({}).missing, ['DATABASE_URL', 'SESSION_SECRET']);
  const { server, base } = await serve(createDisponzoApp({}));
  t.after(() => server.close());
  for (const path of ['/api/auth/status', '/api/auth/login', '/api/work-orders', '/api/public/v1/assets']) {
    const res = await fetch(`${base}${path}`);
    const body = await res.json() as any;
    assert.equal(res.status, 503, path);
    assert.equal(body.code, 'CONFIGURATION_PENDING');
    assert.equal(body.token, undefined);
    assert.doesNotMatch(JSON.stringify(body), /postgres:\/\/|password=/i);
  }
  const health = await fetch(`${base}/healthz`);
  assert.equal(health.status, 503);
});

test('API por empresa, webhook assinado, offline idempotente e confiabilidade', async (t) => {
  resetLoginRateLimitForTests();
  setDbForTests(buildSeedDatabase());
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter());
  const { server, base } = await serve(app);
  const captured: Array<{ url: string; headers: any; body: string }> = [];
  setWebhookFetchForTests(async (url: any, init: any) => {
    captured.push({ url: String(url), headers: init.headers, body: String(init.body) });
    return new Response('ok', { status: 200 });
  });
  t.after(() => { server.close(); setDbForTests(null); setWebhookFetchForTests(null); });
  const call = async (path: string, options: RequestInit = {}, token?: string) => {
    const res = await fetch(`${base}/api${path}`, {
      ...options,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(options.headers ?? {}) },
    });
    return { status: res.status, body: await res.json().catch(() => ({})) as any };
  };
  const post = (path: string, body: unknown, token?: string) => call(path, { method: 'POST', body: JSON.stringify(body) }, token);
  assert.equal((await post('/auth/bootstrap', { password: 'SenhaForte123', syncDemoUsers: true })).status, 200);
  const admin = await post('/auth/login', { companyCode: 'CALCBRASIL', identifier: 'admin@calcadosbrasil.com.br', password: 'SenhaForte123' });
  const mechanic = await post('/auth/login', { companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '4826' });
  assert.equal(admin.status, 200, JSON.stringify(admin.body));
  assert.equal(mechanic.status, 200, JSON.stringify(mechanic.body));
  const adminToken = admin.body.token; const mechanicToken = mechanic.body.token;

  // Gestão só da conta principal/dono; segredo aparece uma vez e só hash fica salvo.
  assert.equal((await post('/integrations/api-keys', { name: 'x', scopes: ['assets:read'] }, mechanicToken)).status, 403);
  const key = await post('/integrations/api-keys', { name: 'ERP', scopes: ['assets:read', 'work_orders:create'] }, adminToken);
  assert.equal(key.status, 201, JSON.stringify(key.body));
  assert.match(key.body.secret, /^dsp_live_/);
  assert.equal(getDb().apiKeys[0].keyHash, hashSecret(key.body.secret));
  assert.equal(JSON.stringify(getDb().apiKeys[0]).includes(key.body.secret), false);
  const assets = await call('/public/v1/assets', { headers: { 'x-api-key': key.body.secret } });
  assert.equal(assets.status, 200);
  assert.ok(assets.body.data.length > 0);
  assert.ok(assets.body.data.every((a: any) => !('companyId' in a)));
  assert.equal((await call('/public/v1/parts', { headers: { 'x-api-key': key.body.secret } })).status, 403, 'escopo mínimo');
  assert.equal((await call('/public/v1/assets', { headers: { 'x-api-key': 'dsp_live_errada' } })).status, 401);

  const hook = await post('/integrations/webhooks', {
    name: 'ERP', url: 'https://example.com/disponzo', events: ['work_order.created', 'preventive.due'],
  }, adminToken);
  assert.equal(hook.status, 201, JSON.stringify(hook.body));
  assert.match(hook.body.secret, /^whsec_/);
  const assetId = assets.body.data[0].id;
  const created = await call('/public/v1/work-orders', {
    method: 'POST', headers: { 'x-api-key': key.body.secret },
    body: JSON.stringify({ assetId, title: 'OS via API', description: 'Teste' }),
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(captured.length, 1);
  const timestamp = captured[0].headers['X-Disponzo-Timestamp'];
  const expected = `sha256=${crypto.createHmac('sha256', hashSecret(hook.body.secret)).update(`${timestamp}.${captured[0].body}`).digest('hex')}`;
  assert.equal(captured[0].headers['X-Disponzo-Signature'], expected);
  assert.equal(getDb().webhookDeliveries[0].status, 'delivered');

  // Preventiva vencendo deduplica; revogação corta a API.
  const due1 = await post('/integrations/webhooks/check-due', {}, adminToken);
  const due2 = await post('/integrations/webhooks/check-due', {}, adminToken);
  assert.ok(due1.body.emitted >= 0);
  assert.equal(due2.body.emitted, 0);
  assert.equal((await call(`/integrations/api-keys/${key.body.apiKey.id}`, { method: 'DELETE' }, adminToken)).status, 200);
  assert.equal((await call('/public/v1/assets', { headers: { 'x-api-key': key.body.secret } })).status, 401);

  // Offline: mecânico inicia/checklist/finaliza/parecer; repetir não duplica.
  const db = getDb();
  const wo = db.workOrders.find((w) => w.companyId === 1 && !w.deletedAt)!;
  const tech = db.technicians.find((x) => x.companyId === 1 && x.userId === mechanic.body.user.id)!;
  wo.status = 'programada'; wo.priority = 'media'; wo.orderType = 'preventiva';
  wo.responsibleId = tech.id; wo.executionStartedAt = null; wo.executionFinishedAt = null; wo.executedByUserId = null;
  let items = db.workOrderChecklistItems.filter((c) => c.workOrderId === wo.id);
  if (!items.length) {
    const item = { id: 999001, companyId: 1, workOrderId: wo.id, description: 'Conferir', checked: false, sortOrder: 1 } as any;
    db.workOrderChecklistItems.push(item); items = [item];
  }
  items.forEach((item) => { item.checked = false; });
  const now = Date.now();
  const mutations = [
    { clientMutationId: 'offline-start', action: 'execution.start', workOrderId: wo.id, payload: {}, clientCreatedAt: new Date(now - 3600000).toISOString() },
    ...items.map((item, i) => ({ clientMutationId: `offline-check-${i}`, action: 'checklist', workOrderId: wo.id, payload: { itemId: item.id, checked: true }, clientCreatedAt: new Date(now - 1800000).toISOString() })),
    { clientMutationId: 'offline-finish', action: 'execution.finish', workOrderId: wo.id, payload: {}, clientCreatedAt: new Date(now - 600000).toISOString() },
    { clientMutationId: 'offline-report', action: 'report', workOrderId: wo.id, payload: {
      technicalReport: 'Serviço feito offline.', noPartsUsedConfirmed: true,
      signature: { receiverName: 'Recebedor', dataUrl: PNG },
    }, clientCreatedAt: new Date(now - 300000).toISOString() },
  ];
  assert.equal((await post('/offline/sync', { mutations }, adminToken)).body.results[0].status, 'rejected', 'admin não executa');
  // A tentativa do admin grava recibo; usa ids novos para o mecânico.
  const mechanicMutations = mutations.map((m) => ({ ...m, clientMutationId: `${m.clientMutationId}-mecanico` }));
  const synced = await post('/offline/sync', { mutations: mechanicMutations }, mechanicToken);
  assert.equal(synced.status, 200, JSON.stringify(synced.body));
  assert.ok(synced.body.results.every((r: any) => r.status === 'applied'), JSON.stringify(synced.body.results));
  assert.equal(wo.status, 'concluida');
  assert.equal(wo.reportByName, mechanic.body.user.name);
  const repeated = await post('/offline/sync', { mutations: mechanicMutations }, mechanicToken);
  assert.ok(repeated.body.results.every((r: any) => r.duplicate === true));
  const conflict = await post('/offline/sync', { mutations: [{
    clientMutationId: 'offline-conflict', action: 'execution.start', workOrderId: wo.id, payload: {},
    clientCreatedAt: new Date().toISOString(),
  }] }, mechanicToken);
  assert.equal(conflict.body.results[0].status, 'conflict');

  const panel = buildReliabilityPanel(db, 1);
  assert.ok(panel.byAsset.length > 0);
  assert.ok(panel.byAsset.every((a) => db.assets.some((asset) => asset.id === a.assetId && asset.companyId === 1)));
  assert.ok('failuresByCode' in panel && 'criticalRecurring' in panel);
  assert.equal((await call('/reliability/panel', {}, adminToken)).status, 200);
});
