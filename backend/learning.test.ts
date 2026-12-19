import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { closeDb, getDb, initDb } from './db.ts';
import {
  analyzePreventiveIntervals,
  applyApprovedInterval,
  buildPendingSuggestions,
  computeFailureRisks,
  isLearningEnabled,
  suggestCauseSolution,
} from './learning.ts';
import type { PoolLike, Queryable } from './persistence.ts';
import { createApiRouter, resetLoginRateLimitForTests } from './routes.ts';
import type { Asset, PreventivePlan, WorkOrder } from './types.ts';

process.env.SESSION_SECRET = 'test-secret-learning-0123456789';
process.env.DEMO_MODE = 'true';
delete process.env.NODE_ENV;

const NOW = new Date('2026-12-18T12:00:00Z');

function asset(partial: Partial<Asset>): Asset {
  return {
    id: 1, companyId: 1, equipmentTypeId: 10, parentId: null, areaId: null,
    costCenterId: null, responsibleId: null, hierarchyLevel: 'maquina',
    tag: 'CMP-01', name: 'Compressor', manufacturer: '', model: '', serialNumber: '',
    year: 2018, location: '', criticality: 'A', status: 'operando',
    operatingHours: 30000, acquisitionValue: 0, qrCodePayload: '',
    createdAt: '2024-01-01T00:00:00Z', deletedAt: null, ...partial,
  };
}

function wo(partial: Partial<WorkOrder>): WorkOrder {
  return {
    id: 1, companyId: 1, code: 'OS-1', assetId: 1, requestId: null, requesterId: null,
    responsibleId: null, specialtyId: null, orderType: 'corretiva_emergencial',
    priority: 'alta', status: 'concluida', description: 'compressor parou com ruido',
    teamName: '', dueDate: '2026-12-01', estimatedHours: 2, actualHours: 3,
    downtimeHours: 4, symptom: 'ruido e parada', failureMode: '', rootCause: 'Rolamento gasto',
    actionTaken: 'Troca do rolamento', laborCost: 0, partsCost: 0, thirdPartyCost: 0,
    totalCost: 500, openedAt: '2026-11-01T10:00:00Z', completedAt: '2026-11-01T14:00:00Z',
    deletedAt: null, ...partial,
  };
}

function plan(partial: Partial<PreventivePlan>): PreventivePlan {
  return {
    id: 1, companyId: 1, code: 'PRV-1', assetId: 1, responsibleId: null,
    title: 'Preventiva mensal', routeType: 'preventiva', frequencyKind: 'mensal',
    frequencyType: 'dias', intervalValue: 30, leadDays: 7, estimatedHours: 2,
    firstExecutionAt: '2026-01-10', lastExecutionAt: '2026-11-10',
    nextExecutionAt: '2026-12-10', tasks: [], active: true, deletedAt: null, ...partial,
  };
}

test('flag: desativado por padrão (ausente, false e demo)', () => {
  assert.equal(isLearningEnabled(undefined), false);
  assert.equal(isLearningEnabled(null), false);
  assert.equal(isLearningEnabled({}), false);
  assert.equal(isLearningEnabled({ learningEnabled: false }), false);
  assert.equal(isLearningEnabled({ learningEnabled: true }), true);
});

test('risco de falha: cálculo com dados conhecidos e explicação', () => {
  // Falhas a cada ~60 dias; última há 55 dias; 1 recente; preventiva atrasada; criticidade A
  const failures = ['2026-04-24', '2026-06-23', '2026-08-22', '2026-10-24'].map((d, i) =>
    wo({ id: i + 1, code: `OS-${i + 1}`, openedAt: `${d}T10:00:00Z`, completedAt: `${d}T14:00:00Z` }),
  );
  const db = {
    assets: [asset({})],
    workOrders: failures,
    preventivePlans: [plan({ nextExecutionAt: '2026-12-01' })],
  };
  const { risks, insufficient } = computeFailureRisks(db, 1, NOW);
  assert.equal(insufficient.length, 0);
  assert.equal(risks.length, 1);
  const risk = risks[0];
  assert.equal(risk.failuresCount, 4);
  assert.ok(risk.mtbfDays !== null && risk.mtbfDays >= 59 && risk.mtbfDays <= 62, `MTBF ${risk.mtbfDays}`);
  assert.equal(risk.daysSinceLastFailure, 54);
  assert.equal(risk.recentFailures90d, 1);
  assert.equal(risk.overduePreventives, 1);
  // tempo ~24/40 + recentes 10/25 + atrasada 12/20 + criticidade 10/10 + idade 3/5
  assert.ok(risk.score >= 55 && risk.score <= 65, `score ${risk.score}`);
  assert.equal(risk.level, 'medio');
  assert.equal(risk.confidence, 'baixa'); // só 4 falhas
  assert.ok(risk.explanation.some((e) => e.includes('MTBF')));
  assert.ok(risk.dataUsed.length >= 2);
  assert.ok(risk.factors.every((f) => f.points !== undefined));
});

test('risco de falha: histórico insuficiente não inventa score', () => {
  const db = {
    assets: [asset({})],
    workOrders: [wo({ id: 1 }), wo({ id: 2, completedAt: '2026-12-01T14:00:00Z' })],
    preventivePlans: [],
  };
  const { risks, insufficient } = computeFailureRisks(db, 1, NOW);
  assert.equal(risks.length, 0);
  assert.equal(insufficient.length, 1);
  assert.match(insufficient[0].reason, /Dados insuficientes/);
});

test('causa/solução: ranqueia semelhantes e isola empresas', () => {
  const sameCompany = [
    wo({ id: 1, code: 'OS-1' }),
    wo({ id: 2, code: 'OS-2', completedAt: '2026-10-01T14:00:00Z' }),
    wo({ id: 3, code: 'OS-3', rootCause: 'Correia rompida', actionTaken: 'Troca da correia', symptom: 'ruido e vibracao' }),
  ];
  const otherCompany = [
    wo({ id: 99, companyId: 2, code: 'OS-OUTRA', rootCause: 'Causa da outra empresa' }),
  ];
  const db = {
    assets: [asset({}), asset({ id: 2, companyId: 2, tag: 'CMP-99' })],
    workOrders: [...sameCompany, ...otherCompany],
  };
  const result = suggestCauseSolution(db, 1, {
    assetId: 1, symptom: 'ruido e parada', description: 'compressor parou',
  });
  assert.equal(result.sufficient, true);
  assert.equal(result.similarCount, 3);
  assert.equal(result.suggestions[0].cause, 'Rolamento gasto');
  assert.equal(result.suggestions[0].occurrences, 2);
  assert.ok(!JSON.stringify(result).includes('outra empresa'));
  assert.ok(!JSON.stringify(result).includes('OS-OUTRA'));

  const none = suggestCauseSolution(
    { assets: [asset({})], workOrders: [] },
    1,
    { assetId: 1, symptom: 'algo novo' },
  );
  assert.equal(none.sufficient, false);
  assert.match(none.message, /Nenhum caso semelhante/);
});

test('intervalo preventivo: encurtar com falhas, alongar sem achados, insuficiente', () => {
  const exec = (id: number, date: string, action = 'Inspecao realizada, sem anomalia') =>
    wo({
      id, code: `OS-P${id}`, orderType: 'preventiva', sourcePlanIds: [1],
      openedAt: `${date}T08:00:00Z`, completedAt: `${date}T10:00:00Z`,
      dueDate: date, rootCause: '', actionTaken: action, symptom: '',
    });

  // 6 execuções sem achado, 0 falhas -> alongar 30 -> 38
  const calm = {
    assets: [asset({})],
    preventivePlans: [plan({})],
    workOrders: ['2026-06-10', '2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10', '2026-11-10']
      .map((d, i) => exec(i + 1, d)),
  };
  const [alongar] = analyzePreventiveIntervals(calm, 1, NOW);
  assert.equal(alongar.sufficient, true);
  assert.equal(alongar.recommendation, 'alongar');
  assert.equal(alongar.suggestedIntervalDays, 38);
  assert.ok(alongar.impact?.includes('Execuções/ano'));

  // 4 execuções com achados + 3 falhas entre -> encurtar 30 -> 23 (round 22.5)
  const troubled = {
    assets: [asset({})],
    preventivePlans: [plan({})],
    workOrders: [
      ...['2026-08-10', '2026-09-10', '2026-10-10', '2026-11-10']
        .map((d, i) => exec(i + 1, d, 'Ajuste de correia e limpeza')),
      wo({ id: 11, completedAt: '2026-09-20T14:00:00Z' }),
      wo({ id: 12, completedAt: '2026-10-20T14:00:00Z' }),
      wo({ id: 13, completedAt: '2026-11-20T14:00:00Z' }),
    ],
  };
  const [encurtar] = analyzePreventiveIntervals(troubled, 1, NOW);
  assert.equal(encurtar.recommendation, 'encurtar');
  assert.equal(encurtar.suggestedIntervalDays, 23);
  assert.equal(encurtar.failuresBetween, 3);

  // Poucas execuções -> insuficiente, sem recomendação
  const few = {
    assets: [asset({})],
    preventivePlans: [plan({})],
    workOrders: [exec(1, '2026-11-10')],
  };
  const [insuf] = analyzePreventiveIntervals(few, 1, NOW);
  assert.equal(insuf.sufficient, false);
  assert.equal(insuf.recommendation, null);
  assert.match(insuf.reason, /Dados insuficientes/);
});

test('aplicar intervalo só via aprovação: recalcula próxima execução', () => {
  const p = plan({ intervalValue: 30, lastExecutionAt: '2026-11-10', nextExecutionAt: '2026-12-10' });
  const applied = applyApprovedInterval(p, 23, '2026-12-18');
  assert.equal(applied.previousIntervalDays, 30);
  assert.equal(p.intervalValue, 23);
  // 10/11 + 23d = 03/12 (já passou) -> fica para hoje, sem esconder o vencimento
  assert.equal(p.nextExecutionAt, '2026-12-18');

  const p2 = plan({ intervalValue: 30, lastExecutionAt: '2026-12-10', nextExecutionAt: '2027-01-09' });
  applyApprovedInterval(p2, 38, '2026-12-18');
  assert.equal(p2.nextExecutionAt, '2027-01-17');
});

test('sugestões pendentes: só risco médio/alto e ajuste de intervalo', () => {
  const db = {
    assets: [asset({})],
    preventivePlans: [plan({ nextExecutionAt: '2026-12-01' })],
    workOrders: ['2026-04-24', '2026-06-23', '2026-08-22', '2026-10-24'].map((d, i) =>
      wo({ id: i + 1, openedAt: `${d}T10:00:00Z`, completedAt: `${d}T14:00:00Z` }),
    ),
  };
  const pending = buildPendingSuggestions(db, 1, NOW);
  assert.ok(pending.some((s) => s.kind === 'risco_falha'));
  assert.ok(pending.every((s) => s.companyId === 1));
  // Outra empresa sem dados: nada
  assert.equal(buildPendingSuggestions(db, 2, NOW).length, 0);
});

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

test('rotas: flag desligada não expõe nada; só o dono ativa; decisão registrada', async (t) => {
  resetLoginRateLimitForTests();
  const pg = new PGlite();
  await initDb({ pool: pglitePool(pg), demoMode: true });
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
    const text = await res.text();
    let body: Record<string, any> = {};
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
    return { status: res.status, body };
  };

  await call('/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ password: 'SenhaForte123', syncDemoUsers: true }),
  });
  const login = async (email: string) => {
    const companyCode = email.includes('courosul') ? 'COUROSUL'
      : email.includes('disponzo') ? undefined : 'CALCBRASIL';
    const res = await call('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ companyCode, identifier: email, password: 'SenhaForte123' }),
    });
    assert.equal(res.status, 200, `${email}: ${JSON.stringify(res.body)}`);
    return res.body.token as string;
  };
  const tokenAdmin = await login('admin@calcadosbrasil.com.br');
  const tokenAdminB = await login('admin@courosul.com.br');
  const tokenOwner = await login('dono@disponzo.com.br');

  // Demo nasce desativado: overview/similar/refresh = 404, sem cálculo exposto
  const db = getDb();
  assert.ok(db.companies.every((c) => c.learningEnabled !== true), 'demo deve nascer desativado');
  assert.equal((await call('/learning/overview', {}, tokenAdmin)).status, 404);
  assert.equal((await call('/learning/similar-cases?assetId=1', {}, tokenAdmin)).status, 404);
  assert.equal((await call('/learning/refresh', { method: 'POST', body: '{}' }, tokenAdmin)).status, 404);

  // Usuário da empresa NÃO ativa (nem via endpoint do dono, nem via settings)
  assert.equal(
    (await call('/companies/1/learning', { method: 'PATCH', body: JSON.stringify({ enabled: true }) }, tokenAdmin)).status,
    403,
  );
  await call('/company/settings', {
    method: 'PUT', body: JSON.stringify({ learningEnabled: true }),
  }, tokenAdmin);
  assert.notEqual(db.companies.find((c) => c.id === 1)?.learningEnabled, true);

  // Dono ativa só a empresa 1
  const on = await call('/companies/1/learning', {
    method: 'PATCH', body: JSON.stringify({ enabled: true }),
  }, tokenOwner);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.company.learningEnabled, true);

  const overview = await call('/learning/overview', {}, tokenAdmin);
  assert.equal(overview.status, 200, JSON.stringify(overview.body));
  assert.equal(overview.body.enabled, true);
  assert.ok(Array.isArray(overview.body.risks));
  assert.ok(String(overview.body.disclaimer).includes('aprovação humana'));

  // Isolamento: empresa 2 continua desativada e sem acesso
  assert.equal((await call('/learning/overview', {}, tokenAdminB)).status, 404);

  // Gerar sugestões e decidir (aceitar/recusar fica registrado)
  const refreshed = await call('/learning/refresh', { method: 'POST', body: '{}' }, tokenAdmin);
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
  const pending = refreshed.body.pending as Array<Record<string, any>>;
  if (pending.length > 0) {
    const target = pending[0];
    const decided = await call(`/learning/suggestions/${target.id}/decision`, {
      method: 'POST', body: JSON.stringify({ decision: 'recusada', note: 'teste' }),
    }, tokenAdmin);
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    assert.equal(decided.body.suggestion.status, 'recusada');
    assert.ok(decided.body.suggestion.decidedByName);
    assert.ok(decided.body.suggestion.decidedAt);
    // Segunda decisão na mesma sugestão é conflito
    assert.equal(
      (await call(`/learning/suggestions/${target.id}/decision`, {
        method: 'POST', body: JSON.stringify({ decision: 'aceita' }),
      }, tokenAdmin)).status,
      409,
    );
    // Empresa B não decide sugestão da A
    assert.equal(
      (await call(`/learning/suggestions/${target.id}/decision`, {
        method: 'POST', body: JSON.stringify({ decision: 'aceita' }),
      }, tokenAdminB)).status,
      404,
    );
  }

  // Aceitar intervalo aplica ao plano somente após aprovação
  const planRow = db.preventivePlans.find((p) => p.companyId === 1 && !p.deletedAt && p.active);
  assert.ok(planRow);
  const beforeInterval = planRow.intervalValue;
  db.learningSuggestions.push({
    id: 999001, companyId: 1, kind: 'intervalo_preventivo',
    dedupeKey: 'intervalo:teste', assetId: planRow.assetId, planId: planRow.id,
    planCode: planRow.code, title: 'Teste de intervalo', summary: '',
    explanation: [], factors: [], confidence: 'media', confidenceReason: 'teste',
    dataUsed: ['teste'], suggestedAction: 'testar',
    currentIntervalDays: beforeInterval, suggestedIntervalDays: beforeInterval + 7,
    status: 'pendente', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    deletedAt: null,
  });
  const appliedRes = await call('/learning/suggestions/999001/decision', {
    method: 'POST', body: JSON.stringify({ decision: 'aceita', note: 'aprovado no teste' }),
  }, tokenAdmin);
  assert.equal(appliedRes.status, 200, JSON.stringify(appliedRes.body));
  assert.equal(planRow.intervalValue, beforeInterval + 7);
  assert.ok(appliedRes.body.suggestion.appliedAt);

  // Causa: decisão registrada via endpoint da OS
  const assetRow = db.assets.find((a) => a.companyId === 1 && !a.deletedAt);
  assert.ok(assetRow);
  const causeRes = await call('/learning/cause-decision', {
    method: 'POST',
    body: JSON.stringify({
      assetId: assetRow.id, cause: 'Rolamento gasto', action: 'Troca do rolamento',
      decision: 'aceita', similarCount: 3,
    }),
  }, tokenAdmin);
  assert.equal(causeRes.status, 201, JSON.stringify(causeRes.body));
  assert.equal(causeRes.body.suggestion.kind, 'causa_solucao');
  assert.equal(causeRes.body.suggestion.status, 'aceita');

  // Dono desativa: volta a não expor nada
  await call('/companies/1/learning', {
    method: 'PATCH', body: JSON.stringify({ enabled: false }),
  }, tokenOwner);
  assert.equal((await call('/learning/overview', {}, tokenAdmin)).status, 404);
});
