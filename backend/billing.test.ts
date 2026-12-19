import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyInvoicePayment,
  computeOwnerBusinessMetrics,
  getNextMonthRef,
  syncInvoicesAndOverdueStatus,
} from './billing.ts';
import type { DatabaseState } from './types.ts';

function makeMinimalDb(): DatabaseState {
  return {
    platformSettings: {
      overdueDaysToBlock: 5,
      trialEndingAlertDays: 5,
      invoiceDueAlertDays: 5,
    },
    subscriptionPlans: [
      {
        id: 1,
        slug: 'basico',
        name: 'Básico',
        description: '',
        monthlyPrice: 390,
        maxUsers: 8,
        maxEquipment: 30,
        enabledModules: ['dashboard'],
      },
    ],
    companies: [
      {
        id: 1,
        razaoSocial: 'Alpha Ind.',
        name: 'Alpha',
        cnpj: '11.111.111/0001-11',
        address: '',
        city: 'SP',
        state: 'SP',
        phone: '',
        email: '',
        responsibleName: '',
        logoUrl: '',
        primaryColor: '#2563EB',
        status: 'ativa',
        planId: 1,
        planName: 'Básico',
        monthlyValue: 390,
        billingDueDay: 5,
        trialDays: 0,
        subscriptionStartedAt: '2026-10-01',
        subscriptionExpiresAt: '2027-01-05',
        paymentStatus: 'pendente',
        plannedAlertDays: [7, 1, 0],
        preventiveMergeWindowDays: 7,
        retentionDays: 90,
        onboardingCompleted: true,
        onboardingStep: 5,
        active: true,
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 2,
        razaoSocial: 'Beta Ind.',
        name: 'Beta',
        cnpj: '22.222.222/0001-22',
        address: '',
        city: 'SC',
        state: 'SC',
        phone: '',
        email: '',
        responsibleName: '',
        logoUrl: '',
        primaryColor: '#0F766E',
        status: 'em_teste',
        planId: 1,
        planName: 'Básico',
        monthlyValue: 890,
        billingDueDay: 15,
        trialDays: 14,
        trialEndsAt: '2026-12-20',
        subscriptionStartedAt: '2026-12-06',
        subscriptionExpiresAt: '2026-12-20',
        paymentStatus: 'isento',
        plannedAlertDays: [7, 1, 0],
        preventiveMergeWindowDays: 7,
        retentionDays: 90,
        onboardingCompleted: false,
        onboardingStep: 1,
        active: true,
        createdAt: '2026-12-06T10:00:00Z',
      },
    ],
    invoices: [
      {
        id: 1,
        companyId: 1,
        companyName: 'Alpha',
        planId: 1,
        planName: 'Básico',
        referenceMonth: '2026-12',
        amount: 390,
        paidAmount: 0,
        dueDate: '2026-12-05',
        paidAt: null,
        paymentMethod: null,
        status: 'pendente',
        notes: '',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    passwordInviteTokens: [],
    profiles: [],
    users: [],
    areas: [],
    costCenters: [],
    specialties: [],
    failureTypes: [],
    failureCauses: [],
    equipmentTypes: [],
    assets: [],
    assetDocuments: [],
    assetSpareParts: [],
    technicians: [],
    technicianCertifications: [],
    onCallSchedules: [],
    serviceRequests: [],
    workOrders: [],
    workOrderChecklistItems: [],
    workOrderLaborLogs: [],
    parts: [],
    stockMovements: [],
    partReservations: [],
    preventivePlans: [],
    preventiveMergeHistory: [],
    dismissedMergePairs: [],
    learningSuggestions: [], companyUnits: [], instruments: [], serviceContracts: [], externalCalls: [],
    suppliers: [],
    purchaseRequests: [],
    failureAnalyses: [],
    tpmTags: [],
    tpmAutonomousRoutines: [],
    tpmOpls: [],
    notifications: [],
    auditLogs: [],
    apiKeys: [], webhookEndpoints: [], webhookDeliveries: [], offlineReceipts: [],
    adminClaimed: false,
  };
}

test('syncInvoicesAndOverdueStatus blocks company after overdueDaysToBlock and emits owner alert', () => {
  const db = makeMinimalDb();
  const ref = new Date('2026-12-17T12:00:00Z'); // 12 dias atrasado (> 5)
  const res = syncInvoicesAndOverdueStatus(db, ref);

  assert.equal(db.invoices[0].status, 'vencida');
  assert.equal(db.companies[0].status, 'inadimplente');
  assert.equal(db.companies[0].active, false);
  assert.ok(res.newNotifications >= 2); // inadimplente + teste_acabando
  assert.ok(db.notifications.some((n) => n.type === 'empresa_inadimplente' && n.companyId === 0));
  assert.ok(db.notifications.some((n) => n.type === 'teste_acabando' && n.companyId === 0));
});

test('applyInvoicePayment supports partial payment and restores company on full settlement', () => {
  const db = makeMinimalDb();
  const ref = new Date('2026-12-17T12:00:00Z');
  syncInvoicesAndOverdueStatus(db, ref);
  assert.equal(db.companies[0].status, 'inadimplente');

  applyInvoicePayment(db.invoices[0], { paidAmount: 200, paymentMethod: 'pix' });
  assert.equal(db.invoices[0].status, 'parcial');
  assert.equal(db.invoices[0].paidAmount, 200);
  syncInvoicesAndOverdueStatus(db, ref);
  assert.equal(db.companies[0].status, 'inadimplente');

  applyInvoicePayment(db.invoices[0], { paidAmount: 190, paymentMethod: 'boleto' });
  assert.equal(db.invoices[0].status, 'paga');
  assert.equal(db.invoices[0].paidAmount, 390);
  syncInvoicesAndOverdueStatus(db, ref);
  assert.equal(db.companies[0].status, 'ativa');
  assert.equal(db.companies[0].active, true);
});

test('computeOwnerBusinessMetrics computes MRR, overdue, and 12-month series', () => {
  const db = makeMinimalDb();
  const ref = new Date('2026-12-17T12:00:00Z');
  syncInvoicesAndOverdueStatus(db, ref);
  const metrics = computeOwnerBusinessMetrics(db, ref);

  assert.equal(metrics.totalCompanies, 2);
  assert.equal(metrics.overdueCompanies, 1);
  assert.equal(metrics.trialCompanies, 1);
  assert.equal(metrics.mrr, 390);
  assert.equal(metrics.overdueTotal, 390);
  assert.equal(metrics.revenueSeries.length, 12);
  assert.equal(getNextMonthRef('2026-12'), '2027-01');
});
