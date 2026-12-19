import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMergePairKey,
  combinePreventiveChecklists,
  combinePreventiveParts,
  computeNextExecutions,
  computeRescheduledDate,
  detectUpcomingMergeGroups,
  escapeHtml,
  frequencyKindToDays,
  inferFrequencyKind,
  sanitizeHexColor,
  sanitizeHttpUrl,
} from './planning.ts';
import type { Asset, PreventivePlan } from './types.ts';

function makePlan(overrides: Partial<PreventivePlan> & { id: number; code: string; assetId: number; nextExecutionAt: string }): PreventivePlan {
  return {
    companyId: 1,
    responsibleId: 1,
    title: 'Plano teste',
    routeType: 'preventiva',
    frequencyType: 'dias',
    intervalValue: 30,
    leadDays: 5,
    estimatedHours: 2,
    lastExecutionAt: null,
    tasks: [],
    plannedParts: [],
    active: true,
    deletedAt: null,
    ...overrides,
  };
}

function makeAsset(id: number, tag: string, name: string): Asset {
  return {
    id,
    companyId: 1,
    parentId: null,
    areaId: 1,
    costCenterId: 1,
    responsibleId: 1,
    hierarchyLevel: 'maquina',
    tag,
    name,
    manufacturer: 'Atlas',
    model: 'GA-30',
    serialNumber: 'SN-1',
    year: 2022,
    location: 'Galpão A',
    criticality: 'A',
    status: 'operando',
    operatingHours: 1000,
    acquisitionValue: 50000,
    qrCodePayload: `disponzo://asset/TESTE/${tag}`,
    createdAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
  };
}

describe('planning helpers', () => {
  it('infere frequência e converte para dias', () => {
    assert.equal(inferFrequencyKind({ frequencyType: 'dias', intervalValue: 7 }), 'semanal');
    assert.equal(inferFrequencyKind({ frequencyType: 'dias', intervalValue: 30 }), 'mensal');
    assert.equal(inferFrequencyKind({ frequencyType: 'horas', intervalValue: 500 }), 'horas');
    assert.equal(frequencyKindToDays('quinzenal'), 15);
    assert.equal(frequencyKindToDays('trimestral'), 90);
  });

  it('calcula as próximas 6 execuções corretamente', () => {
    const dates = computeNextExecutions(
      { nextExecutionAt: '2026-12-18', frequencyKind: 'semanal', frequencyType: 'dias', intervalValue: 7 },
      6,
    );
    assert.equal(dates.length, 6);
    assert.deepEqual(dates, [
      '2026-12-18',
      '2026-12-25',
      '2027-01-01',
      '2027-01-08',
      '2027-01-15',
      '2027-01-22',
    ]);
  });

  it('reagenda por data programada ou data real', () => {
    const plan = {
      nextExecutionAt: '2026-12-10',
      frequencyKind: 'mensal' as const,
      frequencyType: 'dias' as const,
      intervalValue: 30,
      rescheduleBase: 'programada' as const,
    };
    assert.equal(computeRescheduledDate(plan, '2026-12-18'), '2027-01-09');
    assert.equal(computeRescheduledDate(plan, '2026-12-18', 'real'), '2027-01-17');
  });

  it('combina checklists sem duplicar e soma peças iguais', () => {
    const tasks = combinePreventiveChecklists([
      { code: 'P1', tasks: ['Checar pressão', 'Limpar filtro de ar'] },
      { code: 'P2', tasks: ['checar   pressão ', 'Reapertar bornes'] },
    ]);
    assert.deepEqual(tasks, ['Checar pressão', 'Limpar filtro de ar', 'Reapertar bornes']);

    const parts = combinePreventiveParts([
      { plannedParts: [{ partId: 10, partCode: 'PEC-010', description: 'Filtro', quantity: 2 }] },
      { plannedParts: [{ partId: 10, partCode: 'PEC-010', description: 'Filtro', quantity: 1 }, { partId: null, partCode: 'EXT-1', description: 'Graxa', quantity: 3 }] },
    ]);
    assert.equal(parts.length, 2);
    assert.equal(parts[0].quantity, 3);
    assert.equal(parts[1].quantity, 3);
  });

  it('detecta grupos de preventivas próximas e respeita pares descartados', () => {
    const asset = makeAsset(10, 'MON-EST-01', 'Esteira Principal');
    const p1 = makePlan({ id: 6, code: 'PREV-006', assetId: 10, frequencyKind: 'semanal', intervalValue: 7, nextExecutionAt: '2026-12-20', estimatedHours: 1.5, tasks: ['A'] });
    const p2 = makePlan({ id: 11, code: 'PREV-011', assetId: 10, frequencyKind: 'mensal', intervalValue: 30, nextExecutionAt: '2026-12-22', estimatedHours: 3, tasks: ['B'] });

    const groups = detectUpcomingMergeGroups([p1, p2], [asset], 7, [], new Date('2026-12-18T12:00:00Z'));
    assert.equal(groups.length, 1);
    assert.equal(groups[0].gapDays, 2);
    assert.equal(groups[0].totalEstimatedHours, 4.5);

    const dismissed = [{
      id: 1,
      companyId: 1,
      pairKey: buildMergePairKey([p1, p2]),
      assetId: 10,
      planIds: [6, 11],
      dismissedByName: 'Admin',
      createdAt: '2026-12-18T12:00:00Z',
    }];
    const afterDismiss = detectUpcomingMergeGroups([p1, p2], [asset], 7, dismissed, new Date('2026-12-18T12:00:00Z'));
    assert.equal(afterDismiss.length, 0);
  });

  it('sanitiza HTML, URLs e cores hex para templates de e-mail', () => {
    assert.equal(escapeHtml('<script>"alert(\'x\')"&'), '&lt;script&gt;&quot;alert(&#39;x&#39;)&quot;&amp;');
    assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeHttpUrl('https://empresa.com.br/logo.png'), 'https://empresa.com.br/logo.png');
    assert.equal(sanitizeHexColor('#1D4ED8'), '#1D4ED8');
    assert.equal(sanitizeHexColor('red;background:url(x)'), '#2563EB');
  });
});
