import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAbcClassification,
  calculateReliabilityMetrics,
  calculateWorkOrderCost,
  formatCurrencyBRL,
  formatDateBR,
  validateWorkOrderCompletion,
} from './calculations';
import type { Part, PreventivePlan, StockMovement, WorkOrder } from './types';

test('calculateWorkOrderCost aggregates labor, net parts, and third party cost', () => {
  const result = calculateWorkOrderCost(
    [
      { hours: 2.5, calculatedCost: 150 },
      { hours: 1.5, calculatedCost: 90 },
    ],
    [
      { movementType: 'saida_os', quantity: 2, unitCost: 45 },
      { movementType: 'devolucao', quantity: 1, unitCost: 45 },
    ],
    220,
  );

  assert.equal(result.actualHours, 4);
  assert.equal(result.laborCost, 240);
  assert.equal(result.partsCost, 45);
  assert.equal(result.thirdPartyCost, 220);
  assert.equal(result.totalCost, 505);
});

test('validateWorkOrderCompletion enforces cause, action, downtime, and parts rule', () => {
  const missingAll = validateWorkOrderCompletion(
    { rootCause: '', actionTaken: '', downtimeHours: -1, noPartsUsedConfirmed: false },
    0,
  );
  assert.equal(missingAll.valid, false);
  assert.equal(missingAll.errors.length, 4);

  const validWithParts = validateWorkOrderCompletion(
    {
      rootCause: 'Desgaste natural de rolamento',
      actionTaken: 'Substituído rolamento SKF 6205',
      downtimeHours: 1.5,
      noPartsUsedConfirmed: false,
    },
    1,
  );
  assert.equal(validWithParts.valid, true);

  const validConfirmedNoParts = validateWorkOrderCompletion(
    {
      rootCause: 'Desajuste mecânico de batente',
      actionTaken: 'Reaperto e calibração do batente',
      downtimeHours: 0.5,
      noPartsUsedConfirmed: true,
    },
    0,
  );
  assert.equal(validConfirmedNoParts.valid, true);
});

test('calculateReliabilityMetrics computes MTBF, MTTR, and Availability accurately', () => {
  const orders: WorkOrder[] = [
    {
      id: 1,
      code: 'OS-001',
      assetId: 1,
      requestId: null,
      requesterId: 1,
      responsibleId: 1,
      specialtyId: 1,
      orderType: 'corretiva_emergencial',
      priority: 'emergencial',
      status: 'concluida',
      description: 'Falha bomba',
      teamName: 'Mecânica',
      dueDate: '2026-12-10T12:00:00Z',
      estimatedHours: 2,
      actualHours: 2,
      downtimeHours: 4,
      symptom: '',
      failureMode: '',
      rootCause: 'Selo rompido',
      actionTaken: 'Troca de selo',
      laborCost: 100,
      partsCost: 150,
      thirdPartyCost: 0,
      totalCost: 250,
      openedAt: '2026-12-09T10:00:00Z',
      completedAt: '2026-12-09T14:00:00Z',
      deletedAt: null,
    },
    {
      id: 2,
      code: 'OS-002',
      assetId: 1,
      requestId: null,
      requesterId: 1,
      responsibleId: 1,
      specialtyId: 1,
      orderType: 'corretiva_planejada',
      priority: 'alta',
      status: 'concluida',
      description: 'Vazamento',
      teamName: 'Mecânica',
      dueDate: '2026-12-15T12:00:00Z',
      estimatedHours: 2,
      actualHours: 2,
      downtimeHours: 2,
      symptom: '',
      failureMode: '',
      rootCause: 'Mangueira ressecada',
      actionTaken: 'Substituída mangueira',
      laborCost: 100,
      partsCost: 80,
      thirdPartyCost: 0,
      totalCost: 180,
      openedAt: '2026-12-11T10:00:00Z',
      completedAt: '2026-12-11T12:00:00Z',
      deletedAt: null,
    },
  ];
  const plans: PreventivePlan[] = [];

  const metrics = calculateReliabilityMetrics(
    orders,
    plans,
    1000,
    new Date('2026-12-17T12:00:00Z'),
  );

  // MTBF = 1000 / 2 = 500; MTTR = (4 + 2) / 2 = 3; Availability = 500 / 503 = 99.40%
  assert.equal(metrics.failureCount, 2);
  assert.equal(metrics.mtbf, 500);
  assert.equal(metrics.mttr, 3);
  assert.equal(metrics.availabilityPercent, 99.4);
  assert.equal(metrics.emergencyCorrectivePercent, 50);
});

test('calculateAbcClassification assigns A, B, and C tiers by value concentration', () => {
  const parts: Part[] = [
    {
      id: 1,
      code: 'P1',
      description: 'Bomba Hidráulica',
      unit: 'UN',
      manufacturer: 'Rexroth',
      unitCost: 5000,
      physicalLocation: 'A1',
      balance: 2,
      minStock: 1,
      maxStock: 4,
      reorderPoint: 2,
      abcClass: 'A',
      lastMovementAt: null,
      deletedAt: null,
    },
    {
      id: 2,
      code: 'P2',
      description: 'Contator 25A',
      unit: 'UN',
      manufacturer: 'WEG',
      unitCost: 150,
      physicalLocation: 'B1',
      balance: 10,
      minStock: 4,
      maxStock: 16,
      reorderPoint: 6,
      abcClass: 'B',
      lastMovementAt: null,
      deletedAt: null,
    },
    {
      id: 3,
      code: 'P3',
      description: 'Parafuso M8',
      unit: 'UN',
      manufacturer: 'Ciser',
      unitCost: 1,
      physicalLocation: 'C1',
      balance: 50,
      minStock: 20,
      maxStock: 200,
      reorderPoint: 40,
      abcClass: 'C',
      lastMovementAt: null,
      deletedAt: null,
    },
  ];
  const movements: StockMovement[] = [
    {
      id: 1,
      partId: 1,
      workOrderId: 1,
      userId: 1,
      movementType: 'saida_os',
      quantity: 2,
      unitCost: 5000,
      notes: '',
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 2,
      partId: 2,
      workOrderId: 2,
      userId: 1,
      movementType: 'saida_os',
      quantity: 5,
      unitCost: 150,
      notes: '',
      createdAt: '2026-12-02T10:00:00Z',
    },
  ];

  const abc = calculateAbcClassification(parts, movements);
  assert.equal(abc[0].partId, 1);
  assert.equal(abc[0].abcClass, 'A');
  assert.equal(abc[2].partId, 3);
  assert.equal(abc[2].abcClass, 'C');
});

test('formatDateBR and formatCurrencyBRL format in Brazilian standard', () => {
  assert.equal(formatDateBR('2026-12-17T10:00:00Z'), '17/12/2026');
  assert.match(formatCurrencyBRL(1234.5), /R\$\s*1\.234,50/);
});
