import { round2 } from './calculations.ts';
import type {
  Company,
  DatabaseState,
  Invoice,
  PaymentMethod,
} from './types.ts';

const OWNER_COMPANY_ID = 0;

function formatDateBrShort(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return isoDate || '—';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function getNextMonthRef(refMonth: string): string {
  const [yStr, mStr] = refMonth.split('-');
  let y = Number(yStr);
  let m = Number(mStr) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function buildDueDate(refMonth: string, dueDay: number): string {
  const [yStr, mStr] = refMonth.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const clamped = Math.max(1, Math.min(28, Math.trunc(Number(dueDay || 10))));
  return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

function addNotificationUnique(
  db: DatabaseState,
  item: Omit<DatabaseState['notifications'][number], 'id'>,
): boolean {
  if (item.dedupeKey && db.notifications.some((n) => n.dedupeKey === item.dedupeKey)) {
    return false;
  }
  const nextId = db.notifications.reduce((max, n) => (n.id > max ? n.id : max), 0) + 1;
  db.notifications.unshift({ ...item, id: nextId });
  return true;
}

export function ensureInvoiceForMonth(
  db: DatabaseState,
  company: Company,
  referenceMonth: string,
): Invoice | null {
  if (company.deletedAt || company.status === 'cancelada') return null;
  const existing = db.invoices.find(
    (inv) => !inv.deletedAt && inv.companyId === company.id && inv.referenceMonth === referenceMonth,
  );
  if (existing) return existing;

  const amount = round2(Number(company.monthlyValue || 0));
  if (amount <= 0) return null;

  const nextId = db.invoices.reduce((max, inv) => (inv.id > max ? inv.id : max), 0) + 1;
  const inv: Invoice = {
    id: nextId,
    companyId: company.id,
    companyName: company.name,
    planId: company.planId,
    planName: company.planName,
    referenceMonth,
    amount,
    paidAmount: 0,
    dueDate: buildDueDate(referenceMonth, company.billingDueDay || 10),
    paidAt: null,
    paymentMethod: null,
    status: 'pendente',
    notes: 'Fatura mensal gerada automaticamente.',
    createdAt: new Date().toISOString(),
    deletedAt: null,
  };
  db.invoices.push(inv);
  return inv;
}

export function applyInvoicePayment(
  invoice: Invoice,
  input: {
    paidAmount: number;
    paymentMethod: PaymentMethod;
    paidAt?: string;
    notes?: string;
  },
): Invoice {
  const addAmount = round2(Math.max(0, Number(input.paidAmount || 0)));
  if (addAmount <= 0) {
    throw new Error('O valor recebido deve ser maior que zero.');
  }
  invoice.paidAmount = round2(Math.min(invoice.amount, (invoice.paidAmount || 0) + addAmount));
  invoice.paymentMethod = input.paymentMethod;
  invoice.paidAt = input.paidAt?.slice(0, 10) || new Date().toISOString().slice(0, 10);
  if (input.notes?.trim()) {
    invoice.notes = input.notes.trim();
  }
  if (invoice.paidAmount >= invoice.amount - 0.009) {
    invoice.paidAmount = invoice.amount;
    invoice.status = 'paga';
  } else {
    invoice.status = 'parcial';
  }
  return invoice;
}

/**
 * Regra automática de faturamento e inadimplência:
 * - Marca faturas pendentes/parciais vencidas como "vencida"
 * - Se fatura está vencida há mais de X dias (configurável, padrão 5), marca empresa como "inadimplente"
 * - Ao regularizar pagamento, reativa automaticamente empresas "inadimplente" para "ativa"
 * - Emite notificações exclusivas do Dono (fatura_vencendo, empresa_inadimplente, teste_acabando)
 */
export function syncInvoicesAndOverdueStatus(
  db: DatabaseState,
  referenceDate: Date = new Date(),
): { updatedInvoices: number; statusChanges: number; newNotifications: number } {
  const settings = db.platformSettings || {
    overdueDaysToBlock: 5,
    trialEndingAlertDays: 5,
    invoiceDueAlertDays: 5,
  };
  const overdueLimit = Math.max(1, Number(settings.overdueDaysToBlock || 5));
  const trialAlertDays = Math.max(1, Number(settings.trialEndingAlertDays || 5));
  const invAlertDays = Math.max(1, Number(settings.invoiceDueAlertDays || 5));

  const todayStr = referenceDate.toISOString().slice(0, 10);
  const refMid = new Date(`${todayStr}T12:00:00Z`).getTime();
  const nowIso = referenceDate.toISOString();
  const currentMonth = todayStr.slice(0, 7);

  let updatedInvoices = 0;
  let statusChanges = 0;
  let newNotifications = 0;

  // Garantir fatura do mês corrente para empresas ativas ou inadimplentes
  for (const company of db.companies) {
    if (company.deletedAt) continue;
    if (company.status === 'ativa' || company.status === 'inadimplente') {
      ensureInvoiceForMonth(db, company, currentMonth);
    }
  }

  for (const inv of db.invoices) {
    if (inv.deletedAt || inv.status === 'paga' || inv.status === 'cancelada') continue;
    const dueMid = new Date(`${inv.dueDate.slice(0, 10)}T12:00:00Z`).getTime();
    const daysToDue = Math.round((dueMid - refMid) / 86400000);

    if (daysToDue < 0 && inv.status !== 'vencida' && inv.status !== 'parcial') {
      inv.status = 'vencida';
      updatedInvoices++;
    } else if (daysToDue < 0 && inv.status === 'parcial') {
      // mantém parcial quando já houve entrada, mas ainda gera alerta se não quitada
      updatedInvoices++;
    }

    if (daysToDue >= 0 && daysToDue <= invAlertDays) {
      const added = addNotificationUnique(db, {
        companyId: OWNER_COMPANY_ID,
        type: 'fatura_vencendo',
        severity: daysToDue <= 2 ? 'warning' : 'info',
        title: `Fatura vencendo · ${inv.companyName}`,
        message: `Competência ${inv.referenceMonth} (R$ ${round2(inv.amount - inv.paidAmount).toFixed(2).replace('.', ',')}) vence em ${daysToDue === 0 ? 'HOJE' : `${daysToDue} dia(s)`} (${formatDateBrShort(inv.dueDate)}).`,
        moduleLink: 'pagamentos',
        targetEntityId: inv.id,
        assetTag: inv.companyName,
        assetName: inv.referenceMonth,
        superAdminOnly: true,
        readByUserIds: [],
        dedupeKey: `owner:fatura_vencendo:${inv.id}:${todayStr}`,
        createdAt: nowIso,
      });
      if (added) newNotifications++;
    }
  }

  for (const company of db.companies) {
    if (company.deletedAt) continue;

    // Alerta de teste gratuito acabando
    if (company.status === 'em_teste' && company.trialEndsAt) {
      const trialMid = new Date(`${company.trialEndsAt.slice(0, 10)}T12:00:00Z`).getTime();
      const daysLeft = Math.round((trialMid - refMid) / 86400000);
      if (daysLeft <= trialAlertDays) {
        const added = addNotificationUnique(db, {
          companyId: OWNER_COMPANY_ID,
          type: 'teste_acabando',
          severity: daysLeft <= 2 ? 'warning' : 'info',
          title: `Período de teste acabando · ${company.name}`,
          message: daysLeft < 0
            ? `O período gratuito de ${company.name} encerrou em ${formatDateBrShort(company.trialEndsAt)}.`
            : `O teste gratuito de ${company.name} termina em ${daysLeft === 0 ? 'HOJE' : `${daysLeft} dia(s)`} (${formatDateBrShort(company.trialEndsAt)}).`,
          moduleLink: 'empresas',
          targetEntityId: company.id,
          assetTag: company.name,
          assetName: company.planName,
          superAdminOnly: true,
          readByUserIds: [],
          dedupeKey: `owner:teste_acabando:${company.id}:${company.trialEndsAt}`,
          createdAt: nowIso,
        });
        if (added) newNotifications++;
      }
    }

    // Não altera automaticamente empresas suspensas ou canceladas manualmente
    if (company.status === 'suspensa' || company.status === 'cancelada') continue;

    const overdueInvoices = db.invoices.filter((inv) => {
      if (inv.deletedAt || inv.companyId !== company.id) return false;
      if (inv.status === 'paga' || inv.status === 'cancelada') return false;
      const dueMid = new Date(`${inv.dueDate.slice(0, 10)}T12:00:00Z`).getTime();
      const daysLate = Math.round((refMid - dueMid) / 86400000);
      return daysLate > overdueLimit;
    });

    if (overdueInvoices.length > 0) {
      const oldest = overdueInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
      const totalDue = round2(overdueInvoices.reduce((s, i) => s + (i.amount - i.paidAmount), 0));
      const daysLate = Math.round(
        (refMid - new Date(`${oldest.dueDate.slice(0, 10)}T12:00:00Z`).getTime()) / 86400000,
      );

      if (company.status !== 'inadimplente') {
        company.status = 'inadimplente';
        company.paymentStatus = 'atrasado';
        company.active = false;
        statusChanges++;
      } else {
        company.paymentStatus = 'atrasado';
        company.active = false;
      }

      const added = addNotificationUnique(db, {
        companyId: OWNER_COMPANY_ID,
        type: 'empresa_inadimplente',
        severity: 'critical',
        title: `Empresa inadimplente · ${company.name}`,
        message: `${company.name} possui fatura vencida há ${daysLate} dias (saldo em aberto: R$ ${totalDue.toFixed(2).replace('.', ',')}). Acesso dos usuários bloqueado automaticamente.`,
        moduleLink: 'pagamentos',
        targetEntityId: oldest.id,
        assetTag: company.name,
        assetName: oldest.referenceMonth,
        superAdminOnly: true,
        readByUserIds: [],
        dedupeKey: `owner:inadimplente:${company.id}:${oldest.id}:${todayStr}`,
        createdAt: nowIso,
      });
      if (added) newNotifications++;
    } else if (company.status === 'inadimplente') {
      // Pagamento regularizado -> libera automaticamente!
      company.status = 'ativa';
      company.paymentStatus = 'em_dia';
      company.active = true;
      statusChanges++;
    } else {
      const hasOpen = db.invoices.some(
        (inv) =>
          !inv.deletedAt &&
          inv.companyId === company.id &&
          (inv.status === 'pendente' || inv.status === 'parcial' || inv.status === 'vencida'),
      );
      if (!hasOpen && company.status === 'ativa') {
        company.paymentStatus = 'em_dia';
      }
    }
  }

  return { updatedInvoices, statusChanges, newNotifications };
}

export interface MonthlyRevenuePoint {
  month: string; // YYYY-MM
  label: string; // Jan/26
  received: number;
  expected: number;
  overdue: number;
}

const MONTH_ABBR = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function computeOwnerBusinessMetrics(
  db: DatabaseState,
  referenceDate: Date = new Date(),
) {
  const companies = db.companies.filter((c) => !c.deletedAt);
  const invoices = db.invoices.filter((i) => !i.deletedAt);
  const currentMonth = referenceDate.toISOString().slice(0, 7);

  const totalCompanies = companies.length;
  const activeCompanies = companies.filter((c) => c.status === 'ativa').length;
  const trialCompanies = companies.filter((c) => c.status === 'em_teste').length;
  const suspendedCompanies = companies.filter((c) => c.status === 'suspensa').length;
  const cancelledCompanies = companies.filter((c) => c.status === 'cancelada').length;
  const overdueCompanies = companies.filter((c) => c.status === 'inadimplente').length;

  const mrr = round2(
    companies
      .filter((c) => c.status === 'ativa' || c.status === 'inadimplente')
      .reduce((sum, c) => sum + Number(c.monthlyValue || 0), 0),
  );

  const receivableThisMonth = round2(
    invoices
      .filter(
        (i) =>
          i.referenceMonth === currentMonth &&
          (i.status === 'pendente' || i.status === 'parcial' || i.status === 'vencida'),
      )
      .reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0),
  );

  const receivedThisMonth = round2(
    invoices
      .filter((i) => i.referenceMonth === currentMonth)
      .reduce((sum, i) => sum + Number(i.paidAmount || 0), 0),
  );

  const overdueTotal = round2(
    invoices
      .filter((i) => i.status === 'vencida' || (i.status === 'parcial' && i.dueDate < referenceDate.toISOString().slice(0, 10)))
      .reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0),
  );

  const newClientsThisMonth = companies.filter(
    (c) => (c.createdAt || c.subscriptionStartedAt || '').slice(0, 7) === currentMonth,
  ).length;

  // Série de receita dos últimos 12 meses
  const revenueSeries: MonthlyRevenuePoint[] = [];
  const baseYear = referenceDate.getUTCFullYear();
  const baseMonth = referenceDate.getUTCMonth(); // 0..11
  for (let offset = 11; offset >= 0; offset--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - offset, 1));
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = `${MONTH_ABBR[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(-2)}`;
    const monthInvs = invoices.filter((i) => i.referenceMonth === ym && i.status !== 'cancelada');
    const received = round2(monthInvs.reduce((s, i) => s + Number(i.paidAmount || 0), 0));
    const overdue = round2(
      monthInvs
        .filter((i) => i.status === 'vencida')
        .reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0),
    );
    const expected = round2(monthInvs.reduce((s, i) => s + Number(i.amount || 0), 0));
    revenueSeries.push({ month: ym, label, received, expected, overdue });
  }

  return {
    totalCompanies,
    activeCompanies,
    trialCompanies,
    suspendedCompanies,
    cancelledCompanies,
    overdueCompanies,
    mrr,
    receivableThisMonth,
    receivedThisMonth,
    overdueTotal,
    newClientsThisMonth,
    revenueSeries,
    totalUsers: db.users.filter((u) => !u.deletedAt && !u.isSuperAdmin && u.companyId > 0).length,
    totalEquipment: db.assets.filter((a) => !a.deletedAt && a.hierarchyLevel === 'maquina').length,
  };
}
