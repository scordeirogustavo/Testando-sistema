import type {
  Asset,
  Company,
  DatabaseState,
  NotificationItem,
  NotificationType,
  Part,
  PreventivePlan,
  ProfileSlug,
  ServiceRequest,
  Technician,
  TechnicianCertification,
  User,
  UserNotificationPreferences,
  WorkOrder,
} from './types.ts';

export const ALL_NOTIFICATION_TYPES: NotificationType[] = [
  'planejada_proxima',
  'preventivas_agrupaveis',
  'preventiva_atrasada',
  'nova_solicitacao',
  'os_atribuida',
  'os_emergencial',
  'estoque_minimo',
  'calibracao_vencendo',
  'assinatura_vencendo',
  'fatura_vencendo',
  'empresa_inadimplente',
  'teste_acabando',
  'nova_empresa',
];

export const OWNER_NOTIFICATION_TYPES: NotificationType[] = [
  'fatura_vencendo',
  'empresa_inadimplente',
  'teste_acabando',
  'nova_empresa',
  'assinatura_vencendo',
];

export function defaultNotificationPreferences(): UserNotificationPreferences {
  return {
    planejada_proxima: true,
    preventivas_agrupaveis: true,
    preventiva_atrasada: true,
    nova_solicitacao: true,
    os_atribuida: true,
    os_emergencial: true,
    estoque_minimo: true,
    calibracao_vencendo: true,
    assinatura_vencendo: true,
    fatura_vencendo: true,
    empresa_inadimplente: true,
    teste_acabando: true,
    nova_empresa: true,
  };
}

export function getEffectivePreferences(user: User): UserNotificationPreferences {
  return {
    ...defaultNotificationPreferences(),
    ...(user.notificationPreferences || {}),
  };
}

export interface NotificationVisibilityOptions {
  /** Quando Admin usa "Testar Perfil", permite pré-visualizar o papel simulado */
  simulatedRole?: ProfileSlug | null;
  referenceDate?: Date;
  retentionDays?: number;
  /** Empresa ativa no contexto (0 = Painel do Dono; > 0 = ERP da empresa) */
  activeCompanyId?: number;
}

/**
 * Isolamento por ambiente (Dono vs Empresa Cliente) + perfil + responsabilidade + preferência + retenção >= 90 dias.
 */
export function canUserReceiveNotification(
  n: NotificationItem,
  user: User,
  effectiveRole: ProfileSlug,
  options: NotificationVisibilityOptions = {},
): boolean {
  if (!user.active || user.deletedAt) return false;

  const isOwnerNotification =
    Boolean(n.superAdminOnly) ||
    n.companyId === 0 ||
    OWNER_NOTIFICATION_TYPES.includes(n.type);

  // 1. Retenção mínima de 90 dias
  const retention = Math.max(90, options.retentionDays ?? 90);
  const ref = options.referenceDate ?? new Date();
  const ageDays = (ref.getTime() - new Date(n.createdAt).getTime()) / 86400000;
  if (ageDays > retention) return false;

  // 2. Preferências individuais do usuário
  const prefs = getEffectivePreferences(user);
  if (prefs[n.type] === false) return false;

  // 3. Ambiente do Dono (companyId 0) — somente Super Administrador
  if (isOwnerNotification) {
    if (!user.isSuperAdmin) return false;
    // Se o Dono entrou explicitamente em uma empresa cliente, mantém as notificações da empresa separadas
    if (options.activeCompanyId !== undefined && options.activeCompanyId > 0) {
      return false;
    }
    return true;
  }

  // 4. Isolamento obrigatório por empresa cliente
  const targetCompanyId =
    user.isSuperAdmin && options.activeCompanyId !== undefined
      ? options.activeCompanyId
      : user.companyId;
  if (targetCompanyId === 0) return false;
  if (n.companyId !== targetCompanyId) return false;

  // 5. Direcionamento por perfil e responsabilidade
  const isSimulatingAnotherRole =
    Boolean(options.simulatedRole) &&
    options.simulatedRole !== 'admin' &&
    options.simulatedRole !== 'super_admin';

  const hasExplicitUsers = Array.isArray(n.targetUserIds) && n.targetUserIds.length > 0;
  const hasTargetRoles = Array.isArray(n.targetRoles) && n.targetRoles.length > 0;

  if (hasExplicitUsers && n.targetUserIds!.includes(user.id)) {
    if (!isSimulatingAnotherRole) return true;
  }

  if (hasTargetRoles && n.targetRoles!.includes(effectiveRole)) {
    return true;
  }

  // Super Admin acessando empresa cliente enxerga alertas de gestão/admin daquela empresa
  if (user.isSuperAdmin && effectiveRole === 'super_admin' && hasTargetRoles) {
    if (
      n.targetRoles!.includes('admin') ||
      n.targetRoles!.includes('gestor') ||
      n.targetRoles!.includes('supervisor') ||
      n.targetRoles!.includes('pcm')
    ) {
      return true;
    }
  }

  // Em simulação de Técnico pelo Administrador, permite visualizar OS atribuídas da planta
  if (isSimulatingAnotherRole && effectiveRole === 'tecnico' && n.type === 'os_atribuida') {
    return true;
  }

  return false;
}

export function formatNotificationForUser(n: NotificationItem, userId: number) {
  const isRead = Array.isArray(n.readByUserIds) && n.readByUserIds.includes(userId);
  return {
    id: n.id,
    companyId: n.companyId,
    type: n.type,
    severity: n.severity,
    title: n.title,
    message: n.message,
    moduleLink: n.moduleLink,
    targetEntityId: n.targetEntityId ?? null,
    assetId: n.assetId ?? null,
    assetTag: n.assetTag ?? null,
    assetName: n.assetName ?? null,
    superAdminOnly: Boolean(n.superAdminOnly),
    read: isRead,
    mergeData: n.mergeData ?? null,
    createdAt: n.createdAt,
  };
}

export interface MergeablePreventiveCandidate {
  assetId: number;
  plans: PreventivePlan[];
  suggestedDate: string;
  gapDays: number;
  dedupeKey: string;
}

/**
 * Identifica preventivas próximas do mesmo equipamento que podem ser JUNTADAS dentro da janela configurada pela empresa.
 */
export function findMergeablePreventivePairs(
  plans: PreventivePlan[],
  windowDays: number,
  referenceDate: Date = new Date(),
): MergeablePreventiveCandidate[] {
  const safeWindow = Math.max(1, Number(windowDays || 5));
  const activePlans = plans.filter((p) => !p.deletedAt && p.active);

  const byAsset = new Map<number, PreventivePlan[]>();
  for (const p of activePlans) {
    const list = byAsset.get(p.assetId) || [];
    list.push(p);
    byAsset.set(p.assetId, list);
  }

  const results: MergeablePreventiveCandidate[] = [];
  for (const [assetId, assetPlans] of byAsset.entries()) {
    if (assetPlans.length < 2) continue;
    const sorted = [...assetPlans].sort((a, b) =>
      a.nextExecutionAt.localeCompare(b.nextExecutionAt),
    );

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        const da = new Date(`${a.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        const dbDate = new Date(`${b.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        const gapDays = Math.round(Math.abs(dbDate.getTime() - da.getTime()) / 86400000);
        const daysFromRefA = Math.round((da.getTime() - referenceDate.getTime()) / 86400000);
        const daysFromRefB = Math.round((dbDate.getTime() - referenceDate.getTime()) / 86400000);

        // Sugere agrupamento quando estão dentro da janela de proximidade e no horizonte próximo
        if (gapDays <= safeWindow && Math.max(daysFromRefA, daysFromRefB) <= 30 && Math.min(daysFromRefA, daysFromRefB) >= -7) {
          const ids = [a.id, b.id].sort((x, y) => x - y);
          const datesKey = [a.nextExecutionAt.slice(0, 10), b.nextExecutionAt.slice(0, 10)].join('_');
          results.push({
            assetId,
            plans: [a, b],
            suggestedDate: a.nextExecutionAt <= b.nextExecutionAt ? a.nextExecutionAt : b.nextExecutionAt,
            gapDays,
            dedupeKey: `merge:${assetId}:${ids.join('-')}:${datesKey}`,
          });
        }
      }
    }
  }

  return results;
}

function nextNotifId(list: NotificationItem[]): number {
  return list.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
}

function formatDateBrShort(isoOrDate: string): string {
  const d = new Date(isoOrDate.length === 10 ? `${isoOrDate}T12:00:00Z` : isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function addNotificationIfUnique(
  db: DatabaseState,
  item: Omit<NotificationItem, 'id'>,
): NotificationItem | null {
  if (item.dedupeKey && db.notifications.some((n) => n.dedupeKey === item.dedupeKey)) {
    return null;
  }
  const created: NotificationItem = {
    ...item,
    id: nextNotifId(db.notifications),
  };
  db.notifications.unshift(created);
  return created;
}

export function pruneExpiredNotifications(db: DatabaseState, referenceDate: Date = new Date()): number {
  const maxRetention = db.companies.reduce(
    (max, c) => Math.max(max, Number(c.retentionDays || 90)),
    90,
  );
  const cutoffMs = referenceDate.getTime() - maxRetention * 86400000;
  const before = db.notifications.length;
  db.notifications = db.notifications.filter((n) => new Date(n.createdAt).getTime() >= cutoffMs);
  return before - db.notifications.length;
}

/**
 * Varredura automática de regras (manutenções planejadas, agrupáveis, atrasadas,
 * estoque abaixo do mínimo, certificações/calibrações vencendo e assinatura da empresa).
 */
export function syncAutomaticNotifications(
  db: DatabaseState,
  referenceDate: Date = new Date(),
): number {
  let createdCount = 0;
  pruneExpiredNotifications(db, referenceDate);

  const todayStr = referenceDate.toISOString().slice(0, 10);
  const nowIso = referenceDate.toISOString();
  const refMid = new Date(`${todayStr}T12:00:00Z`);

  for (const company of db.companies) {
    if (!company.active) continue;
    const alertDays =
      Array.isArray(company.plannedAlertDays) && company.plannedAlertDays.length > 0
        ? company.plannedAlertDays
        : [7, 1, 0];

    const companyAssets = db.assets.filter(
      (a) => !a.deletedAt && a.companyId === company.id,
    );
    const companyPlans = db.preventivePlans.filter(
      (p) => !p.deletedAt && p.active && p.companyId === company.id,
    );
    const companyOrders = db.workOrders.filter(
      (w) => !w.deletedAt && w.companyId === company.id,
    );
    const companyParts = db.parts.filter(
      (p) => !p.deletedAt && p.companyId === company.id,
    );
    const companyTechs = db.technicians.filter(
      (t) => !t.deletedAt && t.active && t.companyId === company.id,
    );

    // 1. Manutenções planejadas / preventivas se aproximando (7d, 1d, 0d configuráveis)
    for (const plan of companyPlans) {
      const asset = companyAssets.find((a) => a.id === plan.assetId);
      const nextDateStr = plan.nextExecutionAt.slice(0, 10);
      const targetMid = new Date(`${nextDateStr}T12:00:00Z`);
      const diffDays = Math.round((targetMid.getTime() - refMid.getTime()) / 86400000);

      if (alertDays.includes(diffDays)) {
        const tech = companyTechs.find((t) => t.id === plan.responsibleId);
        const dayLabel =
          diffDays === 0
            ? 'Execução programada para HOJE'
            : diffDays === 1
              ? 'Execução amanhã (faltam 1 dia)'
              : `Vence em ${diffDays} dias`;
        const added = addNotificationIfUnique(db, {
          companyId: company.id,
          type: 'planejada_proxima',
          severity: diffDays === 0 ? 'warning' : 'info',
          title: `Preventiva ${plan.code} · ${dayLabel}`,
          message: `${plan.title} (${formatDateBrShort(nextDateStr)}).`,
          moduleLink: 'preventivas',
          targetEntityId: plan.id,
          assetId: asset?.id ?? plan.assetId,
          assetTag: asset?.tag ?? null,
          assetName: asset?.name ?? null,
          targetRoles: ['pcm', 'supervisor', 'gestor'],
          targetUserIds: tech?.userId ? [tech.userId] : [],
          readByUserIds: [],
          dedupeKey: `planejada_proxima:plan:${plan.id}:d${diffDays}:${nextDateStr}`,
          createdAt: nowIso,
        });
        if (added) createdCount++;
      }

      // 2. Preventiva atrasada (notificação diária até executar ou reagendar)
      if (diffDays < 0) {
        const added = addNotificationIfUnique(db, {
          companyId: company.id,
          type: 'preventiva_atrasada',
          severity: 'warning',
          title: `Preventiva Atrasada · ${plan.code}`,
          message: `${plan.title} está atrasada há ${Math.abs(diffDays)} dia(s) (prevista para ${formatDateBrShort(nextDateStr)}).`,
          moduleLink: 'preventivas',
          targetEntityId: plan.id,
          assetId: asset?.id ?? plan.assetId,
          assetTag: asset?.tag ?? null,
          assetName: asset?.name ?? null,
          targetRoles: ['pcm', 'supervisor', 'gestor'],
          readByUserIds: [],
          dedupeKey: `preventiva_atrasada:plan:${plan.id}:${todayStr}`,
          createdAt: nowIso,
        });
        if (added) createdCount++;
      }
    }

    // Também checa OS planejadas/programadas se aproximando
    for (const wo of companyOrders) {
      if (wo.status !== 'planejada' && wo.status !== 'programada') continue;
      if (wo.orderType === 'corretiva_emergencial') continue;
      const dueStr = wo.dueDate.slice(0, 10);
      const dueMid = new Date(`${dueStr}T12:00:00Z`);
      const diffDays = Math.round((dueMid.getTime() - refMid.getTime()) / 86400000);
      if (alertDays.includes(diffDays)) {
        const asset = companyAssets.find((a) => a.id === wo.assetId);
        const tech = companyTechs.find((t) => t.id === wo.responsibleId);
        const dayLabel = diffDays === 0 ? 'para HOJE' : `em ${diffDays} dia(s)`;
        const added = addNotificationIfUnique(db, {
          companyId: company.id,
          type: 'planejada_proxima',
          severity: diffDays === 0 ? 'warning' : 'info',
          title: `OS Planejada ${wo.code} vence ${dayLabel}`,
          message: `${wo.description.slice(0, 95)} (${formatDateBrShort(dueStr)}).`,
          moduleLink: 'ordens_servico',
          targetEntityId: wo.id,
          assetId: asset?.id ?? wo.assetId,
          assetTag: asset?.tag ?? null,
          assetName: asset?.name ?? null,
          targetRoles: ['pcm', 'supervisor', 'gestor'],
          targetUserIds: tech?.userId ? [tech.userId] : [],
          readByUserIds: [],
          dedupeKey: `planejada_proxima:wo:${wo.id}:d${diffDays}:${dueStr}`,
          createdAt: nowIso,
        });
        if (added) createdCount++;
      }
    }

    // 3. Preventivas próximas do mesmo equipamento que podem ser JUNTADAS
    const dismissedKeys = new Set(
      (db.dismissedMergePairs || [])
        .filter((d) => d.companyId === company.id)
        .map((d) => d.pairKey),
    );
    const mergeCandidates = findMergeablePreventivePairs(
      companyPlans,
      company.preventiveMergeWindowDays,
      refMid,
    );
    for (const pair of mergeCandidates) {
      const sortedParts = [...pair.plans]
        .sort((a, b) => a.id - b.id)
        .map((p) => `${p.id}@${p.nextExecutionAt.slice(0, 10)}`);
      const pairKey = `pair:${sortedParts.join('|')}`;
      if (dismissedKeys.has(pairKey)) continue;

      const asset = companyAssets.find((a) => a.id === pair.assetId);
      const codes = pair.plans.map((p) => p.code);
      const added = addNotificationIfUnique(db, {
        companyId: company.id,
        type: 'preventivas_agrupaveis',
        severity: 'info',
        title: `Agrupar preventivas em ${asset?.tag || 'Equipamento'}`,
        message: `${codes.join(' e ')} estão a ${pair.gapDays} dia(s) de distância. Deseja juntar em uma única parada?`,
        moduleLink: 'preventivas',
        targetEntityId: pair.plans[0].id,
        assetId: asset?.id ?? pair.assetId,
        assetTag: asset?.tag ?? null,
        assetName: asset?.name ?? null,
        targetRoles: ['pcm', 'supervisor', 'gestor'],
        readByUserIds: [],
        dedupeKey: pair.dedupeKey,
        mergeData: {
          assetId: pair.assetId,
          planIds: pair.plans.map((p) => p.id),
          planCodes: codes,
          suggestedDate: pair.suggestedDate,
          decision: 'pendente',
        },
        createdAt: nowIso,
      });
      if (added) createdCount++;
    }

    // 4. Estoque abaixo do mínimo
    for (const part of companyParts) {
      if (part.balance <= part.minStock) {
        const added = addNotificationIfUnique(db, {
          companyId: company.id,
          type: 'estoque_minimo',
          severity: part.balance === 0 ? 'critical' : 'warning',
          title: `Estoque Mínimo · ${part.code}`,
          message: `${part.description}: saldo ${part.balance} ${part.unit} (mínimo ${part.minStock} ${part.unit}).`,
          moduleLink: 'estoque',
          targetEntityId: part.id,
          assetId: null,
          assetTag: part.code,
          assetName: part.description,
          targetRoles: ['almoxarife', 'pcm', 'gestor'],
          readByUserIds: [],
          dedupeKey: `estoque_minimo:part:${part.id}:${todayStr}`,
          createdAt: nowIso,
        });
        if (added) createdCount++;
      }
    }

    // 5. Calibrações ou certificações vencendo (<= 30 dias ou vencidas)
    for (const cert of db.technicianCertifications) {
      if (cert.deletedAt || cert.companyId !== company.id) continue;
      const tech = companyTechs.find((t) => t.id === cert.technicianId);
      if (!tech) continue;
      const expStr = cert.expiresAt.slice(0, 10);
      const expMid = new Date(`${expStr}T12:00:00Z`);
      const diffDays = Math.round((expMid.getTime() - refMid.getTime()) / 86400000);
      if (diffDays <= 30) {
        const statusDesc =
          diffDays < 0
            ? `vencida há ${Math.abs(diffDays)} dia(s)`
            : `vence em ${diffDays} dia(s) (${formatDateBrShort(expStr)})`;
        const added = addNotificationIfUnique(db, {
          companyId: company.id,
          type: 'calibracao_vencendo',
          severity: diffDays < 0 ? 'critical' : 'warning',
          title: `${cert.code} ${diffDays < 0 ? 'Vencida' : 'Vencendo'} · ${tech.name}`,
          message: `${cert.name} está ${statusDesc}.`,
          moduleLink: 'equipe',
          targetEntityId: cert.id,
          assetId: null,
          assetTag: tech.registrationCode,
          assetName: tech.name,
          targetRoles: ['supervisor', 'gestor', 'pcm'],
          targetUserIds: tech.userId ? [tech.userId] : [],
          readByUserIds: [],
          dedupeKey: `calibracao_vencendo:cert:${cert.id}:${expStr}`,
          createdAt: nowIso,
        });
        if (added) createdCount++;
      }
    }

    // 6. Assinatura da empresa vencendo (APENAS para Super Administrador)
    const subStr = company.subscriptionExpiresAt.slice(0, 10);
    const subMid = new Date(`${subStr}T12:00:00Z`);
    const subDiff = Math.round((subMid.getTime() - refMid.getTime()) / 86400000);
    if (subDiff <= 15) {
      const added = addNotificationIfUnique(db, {
        companyId: 0,
        type: 'assinatura_vencendo',
        severity: subDiff <= 3 ? 'critical' : 'warning',
        title: `Assinatura ${company.planName} vencendo · ${company.name}`,
        message: `A assinatura de ${company.name} ${subDiff < 0 ? 'venceu em' : `vence em ${subDiff} dia(s) (`}${formatDateBrShort(subStr)}${subDiff < 0 ? '' : ')'}.`,
        moduleLink: 'empresas',
        targetEntityId: company.id,
        assetId: null,
        assetTag: company.name,
        assetName: company.planName,
        superAdminOnly: true,
        readByUserIds: [],
        dedupeKey: `assinatura_vencendo:${company.id}:${subStr}`,
        createdAt: nowIso,
      });
      if (added) createdCount++;
    }
  }

  return createdCount;
}

export function emitServiceRequestCreatedNotification(
  db: DatabaseState,
  reqItem: ServiceRequest,
  asset: Asset | undefined,
  requesterName: string,
) {
  const companyId = reqItem.companyId ?? asset?.companyId;
  if (!companyId) return null;
  return addNotificationIfUnique(db, {
    companyId,
    type: 'nova_solicitacao',
    severity: reqItem.urgency === 'critica' ? 'critical' : 'info',
    title: `Nova Solicitação ${reqItem.code}`,
    message: `${requesterName} abriu solicitação (${reqItem.urgency}) para ${asset?.tag || 'equipamento'}.`,
    moduleLink: 'solicitacoes',
    targetEntityId: reqItem.id,
    assetId: asset?.id ?? reqItem.assetId,
    assetTag: asset?.tag ?? null,
    assetName: asset?.name ?? null,
    targetRoles: ['supervisor', 'gestor', 'pcm'],
    readByUserIds: [],
    createdAt: new Date().toISOString(),
  });
}

export function emitWorkOrderEventNotifications(
  db: DatabaseState,
  wo: WorkOrder,
  asset: Asset | undefined,
  options: { isNew: boolean; previousResponsibleId?: number | null },
) {
  const companyId = wo.companyId ?? asset?.companyId;
  if (!companyId) return [];
  const now = new Date().toISOString();

  // Notificação de OS Emergencial (destacada em vermelho + toast para Gestor e Supervisor)
  if (
    options.isNew &&
    (wo.orderType === 'corretiva_emergencial' || wo.priority === 'emergencial')
  ) {
    addNotificationIfUnique(db, {
      companyId,
      type: 'os_emergencial',
      severity: 'critical',
      title: `OS EMERGENCIAL ${wo.code} Aberta`,
      message: `${asset?.tag || 'Equipamento'}: ${wo.description.slice(0, 110)}`,
      moduleLink: 'ordens_servico',
      targetEntityId: wo.id,
      assetId: asset?.id ?? wo.assetId,
      assetTag: asset?.tag ?? null,
      assetName: asset?.name ?? null,
      targetRoles: ['gestor', 'supervisor'],
      readByUserIds: [],
      dedupeKey: `os_emergencial:${wo.id}`,
      createdAt: now,
    });
  }

  // Notificação de atribuição de OS para o técnico responsável
  if (
    wo.responsibleId &&
    (options.isNew || wo.responsibleId !== options.previousResponsibleId)
  ) {
    const tech = db.technicians.find((t) => t.id === wo.responsibleId && !t.deletedAt);
    const targetUserIds = tech?.userId ? [tech.userId] : [];
    if (targetUserIds.length > 0) {
      addNotificationIfUnique(db, {
        companyId,
        type: 'os_atribuida',
        severity: wo.priority === 'emergencial' ? 'critical' : 'info',
        title: `OS ${wo.code} atribuída a você`,
        message: `${tech?.name || 'Técnico'} — ${asset?.tag || 'Ativo'}: ${wo.description.slice(0, 95)}`,
        moduleLink: 'ordens_servico',
        targetEntityId: wo.id,
        assetId: asset?.id ?? wo.assetId,
        assetTag: asset?.tag ?? null,
        assetName: asset?.name ?? null,
        targetUserIds,
        readByUserIds: [],
        createdAt: now,
      });
    }
  }
}

export function emitLowStockNotification(db: DatabaseState, part: Part) {
  if (part.balance > part.minStock) return null;
  const companyId = part.companyId;
  if (!companyId) return null;
  return addNotificationIfUnique(db, {
    companyId,
    type: 'estoque_minimo',
    severity: part.balance === 0 ? 'critical' : 'warning',
    title: `Estoque Abaixo do Mínimo · ${part.code}`,
    message: `${part.description} atingiu ${part.balance} ${part.unit} (mínimo ${part.minStock} ${part.unit}).`,
    moduleLink: 'estoque',
    targetEntityId: part.id,
    assetId: null,
    assetTag: part.code,
    assetName: part.description,
    targetRoles: ['almoxarife', 'pcm', 'gestor'],
    readByUserIds: [],
    createdAt: new Date().toISOString(),
  });
}

export function emitCertificationNotification(
  db: DatabaseState,
  cert: TechnicianCertification,
  tech: Technician,
  referenceDate: Date = new Date(),
) {
  const companyId = cert.companyId ?? tech.companyId;
  if (!companyId) return null;
  const expStr = cert.expiresAt.slice(0, 10);
  const diffDays = Math.round(
    (new Date(`${expStr}T12:00:00Z`).getTime() - referenceDate.getTime()) / 86400000,
  );
  if (diffDays > 30) return null;
  return addNotificationIfUnique(db, {
    companyId,
    type: 'calibracao_vencendo',
    severity: diffDays < 0 ? 'critical' : 'warning',
    title: `Certificação / Calibração ${cert.code} · ${tech.name}`,
    message: `${cert.name} ${diffDays < 0 ? 'vencida' : `vence em ${diffDays} dia(s)`} (${formatDateBrShort(expStr)}).`,
    moduleLink: 'equipe',
    targetEntityId: cert.id,
    assetId: null,
    assetTag: tech.registrationCode,
    assetName: tech.name,
    targetRoles: ['supervisor', 'gestor', 'pcm'],
    targetUserIds: tech.userId ? [tech.userId] : [],
    readByUserIds: [],
    dedupeKey: `calibracao_vencendo:cert:${cert.id}:${expStr}`,
    createdAt: new Date().toISOString(),
  });
}
