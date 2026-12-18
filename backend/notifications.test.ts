import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserReceiveNotification,
  defaultNotificationPreferences,
  findMergeablePreventivePairs,
  pruneExpiredNotifications,
  syncAutomaticNotifications,
} from './notifications';
import type { DatabaseState, NotificationItem, PreventivePlan, User } from './types';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 10,
    companyId: 1,
    profileId: 2,
    isSuperAdmin: false,
    name: 'Usuário Teste',
    email: 'teste@manutpro.com.br',
    passwordHash: '',
    department: 'Manutenção',
    active: true,
    notificationPreferences: defaultNotificationPreferences(),
    createdAt: '2026-01-01T10:00:00Z',
    deletedAt: null,
    ...overrides,
  };
}

test('canUserReceiveNotification enforces company isolation and Super Admin guard', () => {
  const ref = new Date('2026-12-17T12:00:00Z');
  const emp2Notif: NotificationItem = {
    id: 1,
    companyId: 2,
    type: 'estoque_minimo',
    severity: 'warning',
    title: 'Estoque Empresa 2',
    message: 'Peça CS-1 abaixo do mínimo',
    moduleLink: 'estoque',
    targetRoles: ['almoxarife', 'gestor', 'admin'],
    readByUserIds: [],
    createdAt: '2026-12-17T10:00:00Z',
  };

  const superAdmin = makeUser({ id: 99, companyId: 0, profileId: 8, isSuperAdmin: true });
  const emp2Gestor = makeUser({ id: 8, companyId: 2, profileId: 2, isSuperAdmin: false });

  assert.equal(canUserReceiveNotification(emp2Notif, superAdmin, 'super_admin', { referenceDate: ref, activeCompanyId: 0 }), false);
  assert.equal(canUserReceiveNotification(emp2Notif, superAdmin, 'super_admin', { referenceDate: ref, activeCompanyId: 2 }), true);
  assert.equal(canUserReceiveNotification(emp2Notif, emp2Gestor, 'gestor', { referenceDate: ref, activeCompanyId: 2 }), true);

  const subNotif: NotificationItem = {
    id: 2,
    companyId: 0,
    type: 'assinatura_vencendo',
    severity: 'warning',
    title: 'Assinatura vencendo',
    message: 'Plano vence em 5 dias',
    moduleLink: 'empresas',
    superAdminOnly: true,
    readByUserIds: [],
    createdAt: '2026-12-17T10:00:00Z',
  };

  const regularGestor = makeUser({ id: 2, companyId: 1, profileId: 2, isSuperAdmin: false });
  assert.equal(canUserReceiveNotification(subNotif, superAdmin, 'super_admin', { referenceDate: ref, activeCompanyId: 0 }), true);
  assert.equal(canUserReceiveNotification(subNotif, superAdmin, 'super_admin', { referenceDate: ref, activeCompanyId: 1 }), false);
  assert.equal(canUserReceiveNotification(subNotif, superAdmin, 'gestor', { referenceDate: ref, simulatedRole: 'gestor', activeCompanyId: 1 }), false);
  assert.equal(canUserReceiveNotification(subNotif, regularGestor, 'gestor', { referenceDate: ref, activeCompanyId: 1 }), false);
});

test('canUserReceiveNotification routes by role, responsibility, and user preferences', () => {
  const ref = new Date('2026-12-17T12:00:00Z');
  const techAssignedNotif: NotificationItem = {
    id: 10,
    companyId: 1,
    type: 'os_atribuida',
    severity: 'info',
    title: 'OS-0050 atribuída',
    message: 'Revisão prensa',
    moduleLink: 'ordens_servico',
    targetUserIds: [5],
    readByUserIds: [],
    createdAt: '2026-12-17T11:00:00Z',
  };

  const assignedTech = makeUser({ id: 5, companyId: 1, profileId: 5 });
  const otherTech = makeUser({ id: 9, companyId: 1, profileId: 5 });
  const operador = makeUser({ id: 6, companyId: 1, profileId: 6 });

  assert.equal(canUserReceiveNotification(techAssignedNotif, assignedTech, 'tecnico', { referenceDate: ref }), true);
  assert.equal(canUserReceiveNotification(techAssignedNotif, otherTech, 'tecnico', { referenceDate: ref }), false);
  assert.equal(canUserReceiveNotification(techAssignedNotif, operador, 'operador', { referenceDate: ref }), false);

  const techPrefsOff = makeUser({
    id: 5,
    companyId: 1,
    profileId: 5,
    notificationPreferences: { ...defaultNotificationPreferences(), os_atribuida: false },
  });
  assert.equal(canUserReceiveNotification(techAssignedNotif, techPrefsOff, 'tecnico', { referenceDate: ref }), false);
});

test('findMergeablePreventivePairs detects weekly and monthly preventives within company window', () => {
  const ref = new Date('2026-12-17T12:00:00Z');
  const plans: PreventivePlan[] = [
    {
      id: 1,
      companyId: 1,
      code: 'PREV-SEM',
      assetId: 10,
      responsibleId: 1,
      title: 'Semanal Esteira',
      routeType: 'inspecao',
      frequencyType: 'dias',
      intervalValue: 7,
      leadDays: 2,
      lastExecutionAt: '2026-12-12',
      nextExecutionAt: '2026-12-19',
      tasks: ['Inspecionar lona'],
      active: true,
      deletedAt: null,
    },
    {
      id: 2,
      companyId: 1,
      code: 'PREV-MEN',
      assetId: 10,
      responsibleId: 1,
      title: 'Mensal Esteira',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      lastExecutionAt: '2026-11-21',
      nextExecutionAt: '2026-12-21',
      tasks: ['Trocar óleo redutor'],
      active: true,
      deletedAt: null,
    },
    {
      id: 3,
      companyId: 1,
      code: 'PREV-LONGE',
      assetId: 10,
      responsibleId: 1,
      title: 'Semestral Esteira',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 180,
      leadDays: 7,
      lastExecutionAt: '2026-07-01',
      nextExecutionAt: '2027-01-10',
      tasks: ['Troca geral'],
      active: true,
      deletedAt: null,
    },
  ];

  const pairsWithin5 = findMergeablePreventivePairs(plans, 5, ref);
  assert.equal(pairsWithin5.length, 1);
  assert.deepEqual(pairsWithin5[0].plans.map((p) => p.code), ['PREV-SEM', 'PREV-MEN']);
  assert.equal(pairsWithin5[0].gapDays, 2);

  const pairsWithin1 = findMergeablePreventivePairs(plans, 1, ref);
  assert.equal(pairsWithin1.length, 0);
});

test('syncAutomaticNotifications and pruneExpiredNotifications enforce 90-day retention and deduplication', () => {
  const ref = new Date('2026-12-17T12:00:00Z');
  const db = {
    companies: [
      {
        id: 1,
        name: 'Fábrica A',
        cnpj: '11.111.111/0001-11',
        planName: 'Enterprise',
        subscriptionExpiresAt: '2026-12-22',
        plannedAlertDays: [7, 1, 0],
        preventiveMergeWindowDays: 5,
        retentionDays: 90,
        active: true,
      },
    ],
    assets: [
      {
        id: 1,
        companyId: 1,
        parentId: null,
        areaId: 1,
        costCenterId: 1,
        responsibleId: 1,
        hierarchyLevel: 'maquina',
        tag: 'COR-01',
        name: 'Prensa 01',
        manufacturer: 'Atom',
        model: 'SE',
        serialNumber: '1',
        year: 2020,
        location: 'A',
        criticality: 'A',
        status: 'operando',
        operatingHours: 1000,
        acquisitionValue: 50000,
        qrCodePayload: 'Q',
        createdAt: '2026-01-01T00:00:00Z',
        deletedAt: null,
      },
    ],
    preventivePlans: [
      {
        id: 1,
        companyId: 1,
        code: 'PREV-001',
        assetId: 1,
        responsibleId: null,
        title: 'Preventiva Mensal',
        routeType: 'preventiva',
        frequencyType: 'dias',
        intervalValue: 30,
        leadDays: 5,
        lastExecutionAt: '2026-11-10',
        nextExecutionAt: '2026-12-15',
        tasks: ['Verificar óleo'],
        active: true,
        deletedAt: null,
      },
      {
        id: 2,
        companyId: 1,
        code: 'PREV-002',
        assetId: 1,
        responsibleId: null,
        title: 'Preventiva 1 dia',
        routeType: 'preventiva',
        frequencyType: 'dias',
        intervalValue: 30,
        leadDays: 5,
        lastExecutionAt: '2026-11-18',
        nextExecutionAt: '2026-12-18',
        tasks: ['Checar sensor'],
        active: true,
        deletedAt: null,
      },
    ],
    workOrders: [],
    parts: [],
    technicians: [],
    technicianCertifications: [],
    notifications: [
      {
        id: 1,
        companyId: 1,
        type: 'nova_solicitacao',
        severity: 'info',
        title: 'Antiga 95d',
        message: 'Expirada',
        moduleLink: 'solicitacoes',
        readByUserIds: [],
        createdAt: '2026-09-10T10:00:00Z', // > 90 dias
      },
      {
        id: 2,
        companyId: 1,
        type: 'nova_solicitacao',
        severity: 'info',
        title: 'Histórico 45d',
        message: 'Deve permanecer',
        moduleLink: 'solicitacoes',
        readByUserIds: [],
        createdAt: '2026-11-02T10:00:00Z', // 45 dias <= 90
      },
    ],
  } as unknown as DatabaseState;

  const firstRun = syncAutomaticNotifications(db, ref);
  assert.ok(firstRun >= 3); // atrasada + 1d antes + agrupaveis + assinatura_vencendo
  assert.equal(db.notifications.some((n) => n.title === 'Antiga 95d'), false);
  assert.equal(db.notifications.some((n) => n.title === 'Histórico 45d'), true);
  assert.equal(db.notifications.some((n) => n.type === 'assinatura_vencendo'), true);

  // Segunda execução no mesmo dia não duplica alertas
  const secondRun = syncAutomaticNotifications(db, ref);
  assert.equal(secondRun, 0);

  const pruned = pruneExpiredNotifications(db, ref);
  assert.equal(pruned, 0);
});
