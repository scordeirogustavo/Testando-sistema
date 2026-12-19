import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { buildSeedDatabase, getDb, setDbForTests } from './db.ts';
import { createApiRouter, resetLoginRateLimitForTests } from './routes.ts';

process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-chars';
process.env.DEMO_MODE = 'true';
delete process.env.NODE_ENV;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('Disponzo: codigo da empresa, PIN, permissoes individuais, execucao do mecanico, reagendamento, recuperacao e isolamento', async (t) => {
  resetLoginRateLimitForTests();
  setDbForTests(buildSeedDatabase());
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter());
  const server = app.listen(0);
  t.after(() => {
    server.close();
    setDbForTests(null);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api`;
  const call = async (path: string, options: RequestInit = {}, token?: string, companyId?: number) => {
    const res = await fetch(`${base}${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(companyId ? { 'x-company-id': String(companyId) } : {}),
        ...(options.headers ?? {}),
      },
    });
    const text = await res.text();
    let body: Record<string, any> = {};
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
    return { status: res.status, body, headers: res.headers };
  };
  const post = (path: string, body: unknown, token?: string, companyId?: number) =>
    call(path, { method: 'POST', body: JSON.stringify(body) }, token, companyId);

  // --- Codigo da empresa ----------------------------------------------------
  assert.equal((await post('/auth/company-code', { code: 'NAOEXISTE' })).status, 404);
  const codeOk = await post('/auth/company-code', { code: 'calcbrasil' });
  assert.equal(codeOk.status, 200);
  assert.equal(codeOk.body.companyName, 'Calçados Brasil');

  const boot = await post('/auth/bootstrap', { password: 'SenhaForte123', syncDemoUsers: true });
  assert.equal(boot.status, 200, JSON.stringify(boot.body));

  // Funcionario sem codigo / com codigo de outra empresa: recusado.
  assert.equal((await post('/auth/login', {
    identifier: 'admin@calcadosbrasil.com.br', password: 'SenhaForte123',
  })).status, 401);
  assert.equal((await post('/auth/login', {
    companyCode: 'COUROSUL', identifier: 'admin@calcadosbrasil.com.br', password: 'SenhaForte123',
  })).status, 401);
  assert.equal((await post('/auth/login', {
    companyCode: 'ERRADO', identifier: 'admin@calcadosbrasil.com.br', password: 'SenhaForte123',
  })).status, 401);

  const adminLogin = await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'admin@calcadosbrasil.com.br', password: 'SenhaForte123',
  });
  assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.body));
  assert.equal(adminLogin.body.features.gerenciar_usuarios, true);
  assert.equal(adminLogin.body.features.executar_servico, false, 'admin nao executa servico');
  assert.equal(adminLogin.body.user.username, 'admin');
  assert.equal(adminLogin.body.mustChangePassword, false);
  const tokenAdmin = adminLogin.body.token as string;

  // Dono entra sem codigo; com codigo errado, recusado.
  const ownerLogin = await post('/auth/login', {
    identifier: 'dono@disponzo.com.br', password: 'SenhaForte123',
  });
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.body));
  assert.equal(ownerLogin.body.features.executar_servico, true);
  const tokenOwner = ownerLogin.body.token as string;
  assert.equal((await post('/auth/login', {
    companyCode: 'ERRADO', identifier: 'dono@disponzo.com.br', password: 'SenhaForte123',
  })).status, 401);

  // --- PIN do Joao: correto, errado com bloqueio ----------------------------
  const pinLogin = await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '4826',
  });
  assert.equal(pinLogin.status, 200, JSON.stringify(pinLogin.body));
  assert.equal(pinLogin.body.features.executar_servico, true);
  assert.equal(pinLogin.body.user.username, 'joao.ferreira');
  const tokenJoao = pinLogin.body.token as string;

  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '0000',
  })).status, 401);
  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '0000',
  })).status, 401);
  const pinBlocked = await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '0000',
  });
  assert.equal(pinBlocked.status, 429, 'terceiro erro bloqueia o PIN');
  assert.ok(pinBlocked.body.retryAfterSeconds >= 30);
  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '4826',
  })).status, 429, 'PIN correto continua bloqueado durante o bloqueio');
  // Expira o bloqueio (simula passagem do tempo) e entra de novo.
  const joao = getDb().users.find((u) => u.id === 5)!;
  joao.pinLockedUntil = new Date(Date.now() - 1000).toISOString();
  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'joao.ferreira', pin: '4826',
  })).status, 200);

  // --- Permissoes individuais ----------------------------------------------
  const gestorLogin = async () => post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'gestor@calcadosbrasil.com.br', password: 'SenhaForte123',
  });
  assert.equal((await gestorLogin()).body.features.relatorios, true);

  const perms = await call('/admin/feature-permissions', {}, tokenAdmin);
  assert.equal(perms.status, 200, JSON.stringify(perms.body));
  assert.ok(perms.body.catalog.some((f: any) => f.key === 'executar_servico' && f.mechanicOnly));
  const gestorRow = perms.body.users.find((u: any) => u.id === 2);
  assert.equal(gestorRow.base.relatorios, true);
  assert.equal(gestorRow.features.executar_servico, false);

  // Liberar execucao para gestor (nao-mecanico): recusado.
  const grantExec = await call('/admin/users/2/feature-permissions', {
    method: 'PUT', body: JSON.stringify({ permissions: { executar_servico: true } }),
  }, tokenAdmin);
  assert.equal(grantExec.status, 400);

  // Ajuste individual nao afeta outro usuario do mesmo perfil.
  const createdGestor2 = await post('/admin/users', {
    name: 'Gestora Dois', email: 'gestor2@calcadosbrasil.com.br',
    password: 'SenhaForte123', profileId: 2, department: 'Gestão',
  }, tokenAdmin);
  assert.equal(createdGestor2.status, 201, JSON.stringify(createdGestor2.body));
  const gestor2Id = createdGestor2.body.user.id as number;

  const removed = await call('/admin/users/2/feature-permissions', {
    method: 'PUT', body: JSON.stringify({ permissions: { relatorios: false } }),
  }, tokenAdmin);
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal(removed.body.features.relatorios, false);
  assert.equal((await gestorLogin()).body.features.relatorios, false);
  const gestor2Login = await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'gestor2@calcadosbrasil.com.br', password: 'SenhaForte123',
  });
  assert.equal(gestor2Login.body.features.relatorios, true, 'outro gestor mantem a base do perfil');
  const tokenGestor = (await gestorLogin()).body.token as string;

  // Conta principal nao remove o proprio gerenciar_usuarios; dono intocavel.
  assert.equal((await call('/admin/users/1/feature-permissions', {
    method: 'PUT', body: JSON.stringify({ permissions: { gerenciar_usuarios: false } }),
  }, tokenAdmin)).status, 400);
  assert.equal((await call('/admin/users/99/feature-permissions', {
    method: 'PUT', body: JSON.stringify({ permissions: { agenda: false } }),
  }, tokenAdmin)).status, 403);
  // Gestor nao gerencia permissoes.
  assert.equal((await call('/admin/feature-permissions', {}, tokenGestor)).status, 403);
  // Reset volta a base.
  assert.equal((await post('/admin/users/2/feature-permissions/reset', {}, tokenAdmin)).status, 200);
  assert.equal((await gestorLogin()).body.features.relatorios, true);

  // --- Isolamento agenda/detalhe entre empresas -----------------------------
  const adminB = await post('/auth/login', {
    companyCode: 'COUROSUL', identifier: 'admin@courosul.com.br', password: 'SenhaForte123',
  });
  assert.equal(adminB.status, 200, JSON.stringify(adminB.body));
  const tokenB = adminB.body.token as string;
  const db = getDb();
  const woA = db.workOrders.find((w) => w.companyId === 1 && !w.deletedAt)!;
  assert.equal((await call(`/work-orders/${woA.id}/detail`, {}, tokenB)).status, 404);
  const agendaB = await call('/agenda', {}, tokenB);
  assert.equal(agendaB.status, 200);
  assert.ok(agendaB.body.events.every((e: any) => e.workOrderId !== woA.id));
  assert.ok(agendaB.body.assets.every((a: any) => a.companyId === 2));
  const agendaA = await call('/agenda', {}, tokenAdmin);
  assert.equal(agendaA.status, 200);
  assert.ok(agendaA.body.units.length > 0);

  // --- Execucao: so mecanico, checklist, pausa desconta, parecer -----------
  const assetA = db.assets.find((a) => a.companyId === 1 && a.hierarchyLevel === 'maquina')!;
  const createdWo = await post('/work-orders', {
    assetId: assetA.id, description: 'Troca de rolamento (teste Disponzo)',
    priority: 'media', responsibleId: 1,
  }, tokenAdmin);
  assert.equal(createdWo.status, 201, JSON.stringify(createdWo.body));
  const woId = createdWo.body.workOrder.id as number;

  // Gestor e admin nao iniciam.
  assert.equal((await post(`/work-orders/${woId}/execution`, { action: 'start' }, tokenGestor)).status, 403);
  assert.equal((await post(`/work-orders/${woId}/execution`, { action: 'start' }, tokenAdmin)).status, 403);
  // Checklist antes de iniciar: recusado.
  const detail0 = await call(`/work-orders/${woId}/detail`, {}, tokenJoao);
  assert.equal(detail0.status, 200);
  const checklist = detail0.body.workOrder.checklist as Array<{ id: number }>;
  assert.ok(checklist.length >= 3);
  assert.equal((await call(`/work-orders/${woId}/checklist/${checklist[0].id}`, {
    method: 'PATCH', body: JSON.stringify({ checked: true }),
  }, tokenJoao)).status, 400);
  // Instrumento vencido bloqueia o start.
  assert.equal((await post(`/work-orders/${woId}/execution`, {
    action: 'start', instrumentId: 2,
  }, tokenJoao)).status, 400);

  const started = await post(`/work-orders/${woId}/execution`, {
    action: 'start', instrumentId: 1,
  }, tokenJoao);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.workOrder.status, 'em_execucao');
  assert.equal(started.body.workOrder.executedByName, 'João Paulo Ferreira');

  // Checklist incompleto nao finaliza; concluir pela rota antiga tambem nao.
  assert.equal((await post(`/work-orders/${woId}/execution`, { action: 'finish' }, tokenJoao)).status, 400);
  assert.equal((await call(`/work-orders/${woId}/status`, {
    method: 'PATCH', body: JSON.stringify({ status: 'concluida' }),
  }, tokenAdmin)).status, 400);

  assert.equal((await post(`/work-orders/${woId}/execution`, { action: 'pause' }, tokenJoao)).status, 400,
    'pausa exige motivo');
  assert.equal((await post(`/work-orders/${woId}/execution`, {
    action: 'pause', reason: 'Aguardando peça',
  }, tokenJoao)).status, 200);
  assert.equal((await post(`/work-orders/${woId}/execution`, { action: 'resume' }, tokenJoao)).status, 200);

  // Simula 2h de relogio com 30min de pausa = 1,5h liquida.
  const wo = getDb().workOrders.find((w) => w.id === woId)!;
  const now = Date.now();
  wo.executionStartedAt = new Date(now - 2 * 3600000).toISOString();
  wo.executionPauses = [{
    pausedAt: new Date(now - 90 * 60000).toISOString(),
    resumedAt: new Date(now - 60 * 60000).toISOString(),
    reason: 'Aguardando peça', byUserId: 5, byName: 'João Paulo Ferreira',
  }];
  for (const item of checklist) {
    assert.equal((await call(`/work-orders/${woId}/checklist/${item.id}`, {
      method: 'PATCH', body: JSON.stringify({ checked: true }),
    }, tokenJoao)).status, 200);
  }
  const finished = await post(`/work-orders/${woId}/execution`, { action: 'finish' }, tokenJoao);
  assert.equal(finished.status, 200, JSON.stringify(finished.body));
  assert.equal(finished.body.workOrder.status, 'aguardando_parecer');
  assert.equal(finished.body.workOrder.actualHours, 1.5, 'pausa descontada do tempo');
  assert.equal(finished.body.executionHours, 1.5);

  // Parecer: gestor nao da; mecanico sem assinatura nao conclui.
  assert.equal((await post(`/work-orders/${woId}/report`, {
    technicalReport: 'ok', noPartsUsedConfirmed: true,
    signature: { receiverName: 'Produção', dataUrl: PNG },
  }, tokenGestor)).status, 403);
  assert.equal((await post(`/work-orders/${woId}/report`, {
    technicalReport: 'Rolamento trocado', noPartsUsedConfirmed: true,
  }, tokenJoao)).status, 400);
  const report = await post(`/work-orders/${woId}/report`, {
    technicalReport: 'Rolamento trocado e testado',
    failureCode: 'rolamento',
    fiveWhys: ['Ruído', 'Folga', 'Desgaste', 'Fim de vida útil', 'Sem troca programada'],
    noPartsUsedConfirmed: true,
    signature: { receiverName: 'Líder de Produção', dataUrl: PNG },
    changedByName: 'Nome Falso do Cliente',
  }, tokenJoao);
  assert.equal(report.status, 200, JSON.stringify(report.body));
  assert.equal(report.body.workOrder.status, 'concluida');
  assert.equal(report.body.workOrder.reportByName, 'João Paulo Ferreira', 'autor e o logado');
  assert.equal(report.body.workOrder.signature.recordedByName, 'João Paulo Ferreira');

  // OS critica exige permissao de seguranca completa.
  const criticalWo = await post('/work-orders', {
    assetId: assetA.id, description: 'Emergencial teste', priority: 'emergencial',
    orderType: 'corretiva_emergencial', responsibleId: 1,
  }, tokenAdmin);
  const criticalId = criticalWo.body.workOrder.id as number;
  assert.equal((await post(`/work-orders/${criticalId}/execution`, { action: 'start' }, tokenJoao)).status, 400);
  assert.equal((await post(`/work-orders/${criticalId}/execution`, {
    action: 'start', safetyPermit: { critical: true, loto: true, epi: true, areaIsolated: true },
  }, tokenJoao)).status, 200);

  // --- Reagendamento grava autor logado -------------------------------------
  const wo2 = await post('/work-orders', {
    assetId: assetA.id, description: 'Preventiva para reagendar', responsibleId: 1,
  }, tokenAdmin);
  const wo2Id = wo2.body.workOrder.id as number;
  assert.equal((await post(`/work-orders/${wo2Id}/reschedule`, {
    newDate: new Date(Date.now() + 86400000).toISOString(),
  }, tokenGestor)).status, 400, 'motivo obrigatorio');
  const rescheduled = await post(`/work-orders/${wo2Id}/reschedule`, {
    newDate: new Date(Date.now() + 2 * 86400000).toISOString(),
    reason: 'Parada de linha remarcada',
    changedByName: 'Autor Falso',
    author: 'Autor Falso',
  }, tokenGestor);
  assert.equal(rescheduled.status, 200, JSON.stringify(rescheduled.body));
  assert.equal(rescheduled.body.workOrder.status, 'programada');
  const history = await call(`/work-orders/${wo2Id}/reschedule-history`, {}, tokenAdmin);
  assert.equal(history.body.history.length, 1);
  assert.equal(history.body.history[0].changedByName, 'Fernanda Albuquerque');
  assert.equal(history.body.history[0].changedByUserId, 2);
  // Mecanico nao reagenda.
  assert.equal((await post(`/work-orders/${wo2Id}/reschedule`, {
    newDate: new Date(Date.now() + 3 * 86400000).toISOString(), reason: 'x',
  }, tokenJoao)).status, 403);

  // --- Tela do operador, cadastros, sensor, relatorios, TV, exportacao -----
  const screen = await call('/company/operator-screen', {
    method: 'PUT',
    body: JSON.stringify({ blocks: { recado: true }, notice: 'Foco nas críticas', weeklyGoal: 10 }),
  }, tokenAdmin);
  assert.equal(screen.status, 200);
  assert.equal(screen.body.notice, 'Foco nas críticas');
  assert.equal((await call('/company/operator-screen', {
    method: 'PUT', body: JSON.stringify({ notice: 'hack' }),
  }, tokenGestor)).status, 403);

  const unit = await post('/company/units', { code: 'CD', name: 'Centro de Distribuição' }, tokenAdmin);
  assert.equal(unit.status, 201);
  assert.equal((await call('/company/units', {}, tokenB)).body.units
    .some((u: any) => u.code === 'CD'), false, 'unidade nao vaza para outra empresa');

  const contract = await post('/service-contracts', {
    supplierName: 'Assistência X', title: 'Compressores', slaHours: 8,
  }, tokenAdmin);
  assert.equal(contract.status, 201, JSON.stringify(contract.body));
  const externalCall = await post(`/service-contracts/${contract.body.contract.id}/calls`, {
    title: 'Compressor sem pressão',
  }, tokenAdmin);
  assert.equal(externalCall.status, 201);
  const slaMs = new Date(externalCall.body.call.dueAt).getTime()
    - new Date(externalCall.body.call.openedAt).getTime();
  assert.equal(slaMs, 8 * 3600000, 'SLA = abertura + slaHours');

  const sensor = await post(`/assets/${assetA.id}/sensor-simulation`, {
    vibrationMmS: 9.4, temperatureC: 95,
  }, tokenAdmin);
  assert.equal(sensor.status, 200, JSON.stringify(sensor.body));
  assert.equal(sensor.body.sensorSimulation.simulated, true);
  assert.ok(sensor.body.workOrder?.id, 'acima do limiar cria OS corretiva');
  const sensorOk = await post(`/assets/${assetA.id}/sensor-simulation`, {
    vibrationMmS: 2, temperatureC: 60,
  }, tokenAdmin);
  assert.equal(sensorOk.body.workOrder, null);

  const hourMeter = await call(`/assets/${assetA.id}/hour-meter`, {
    method: 'PATCH', body: JSON.stringify({ hourMeter: 99999 }),
  }, tokenJoao);
  assert.equal(hourMeter.status, 200, JSON.stringify(hourMeter.body));
  assert.ok(Array.isArray(hourMeter.body.overduePreventives));

  const summary = await call('/reports/summary', {}, tokenAdmin);
  assert.equal(summary.status, 200, JSON.stringify(summary.body));
  assert.ok(summary.body.completed >= 1);
  assert.ok(Array.isArray(summary.body.costByAsset));
  assert.ok(summary.body.failuresByCode.some((f: any) => f.code === 'rolamento'));
  const tv = await call('/tv', {}, tokenAdmin);
  assert.equal(tv.status, 200);
  assert.ok(Array.isArray(tv.body.today) && Array.isArray(tv.body.stoppedAssets));
  const audit = await call('/admin/audit', {}, tokenAdmin);
  assert.equal(audit.status, 200);
  assert.ok(audit.body.auditLogs.length > 0);
  assert.equal((await call('/admin/audit', {}, tokenGestor)).status, 403);

  const csv = await call('/exports/assets.csv', {}, tokenAdmin);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type') || '', /text\/csv/);
  assert.match(csv.body.raw, /tag;nome/);
  const preview = await post('/admin/import/preview', {
    entity: 'parts',
    csvContent: 'codigo;descricao\nPEC-NOVA;Peça nova\nPEC-NOVA;Duplicada',
  }, tokenAdmin);
  assert.equal(preview.status, 200);
  assert.equal(preview.body.totalRows, 2);
  assert.equal(preview.body.errorRows, 1);
  const integrations = await call('/integrations', {}, tokenAdmin);
  assert.ok(integrations.body.items.every((i: any) => i.status === 'nao_conectado'));

  // --- Recuperacao do dono: senha temporaria forca troca --------------------
  assert.equal((await post('/owner/companies/1/recovery', {
    action: 'temporary-password',
  }, tokenAdmin)).status, 403, 'so o dono recupera acesso');
  const recovery = await post('/owner/companies/1/recovery', {
    action: 'temporary-password',
  }, tokenOwner);
  assert.equal(recovery.status, 200, JSON.stringify(recovery.body));
  const temporaryPassword = recovery.body.temporaryPassword as string;
  assert.ok(temporaryPassword.length >= 12);
  assert.equal(recovery.body.mustChangePassword, true);

  const tempLogin = await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'admin@calcadosbrasil.com.br',
    password: temporaryPassword,
  });
  assert.equal(tempLogin.status, 200, JSON.stringify(tempLogin.body));
  assert.equal(tempLogin.body.mustChangePassword, true);
  const tokenTemp = tempLogin.body.token as string;
  assert.equal((await call('/agenda', {}, tokenTemp)).status, 403,
    'senha temporaria nao libera o sistema antes da troca');
  const changed = await post('/auth/change-password', {
    currentPassword: temporaryPassword, newPassword: 'SenhaNova456',
  }, tokenTemp);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.mustChangePassword, false);
  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'admin@calcadosbrasil.com.br',
    password: 'SenhaNova456',
  })).status, 200);
  assert.equal((await post('/auth/login', {
    companyCode: 'CALCBRASIL', identifier: 'admin@calcadosbrasil.com.br',
    password: temporaryPassword,
  })).status, 401, 'senha temporaria nao vale apos a troca');

  // QR do dossie no formato disponzo, da empresa do tenant.
  const dossier = await call(`/assets/${assetA.id}/dossier`, {}, tokenAdmin);
  assert.equal(dossier.status, 200);
  assert.match(dossier.body.qrCodePayload, /^disponzo:\/\/asset\/CALCBRASIL\//);
  assert.equal((await call(`/assets/${assetA.id}/dossier`, {}, tokenB)).status, 404);

  // Recuperacao: reativar conta principal, restaurar permissoes, desbloquear.
  const mainAdmin = getDb().users.find((u) => u.id === 1)!;
  mainAdmin.active = false;
  mainAdmin.featurePermissions = { agenda: false };
  assert.equal((await post('/owner/companies/1/recovery', {
    action: 'reactivate-main',
  }, tokenOwner)).status, 200);
  assert.equal(mainAdmin.active, true);
  assert.equal((await post('/owner/companies/1/recovery', {
    action: 'restore-permissions',
  }, tokenOwner)).status, 200);
  assert.deepEqual(mainAdmin.featurePermissions, {});
  const unlock = await post('/owner/companies/3/recovery', {
    action: 'unlock-company',
  }, tokenOwner);
  assert.equal(unlock.status, 200, JSON.stringify(unlock.body));
  assert.equal(unlock.body.company.status, 'ativa');
  assert.equal(unlock.body.company.paymentStatus, 'em_dia');

  // Dono dentro da empresa via x-company-id enxerga permissoes; sem entrar, nao.
  assert.equal((await call('/admin/feature-permissions', {}, tokenOwner)).status, 400);
  assert.equal((await call('/admin/feature-permissions', {}, tokenOwner, 1)).status, 200);
  assert.ok(gestor2Id > 0);
});
