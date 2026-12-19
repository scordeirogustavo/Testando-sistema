export type ProfileSlug =
  | 'super_admin'
  | 'admin'
  | 'gestor'
  | 'pcm'
  | 'supervisor'
  | 'tecnico'
  | 'operador'
  | 'almoxarife';

export type FeatureKey =
  | 'agenda' | 'planejadas' | 'criar_planejadas' | 'criar_os' | 'atribuir_responsavel'
  | 'reagendar' | 'executar_servico' | 'checklist' | 'parecer_tecnico' | 'estoque'
  | 'baixar_pecas' | 'compras' | 'aprovar_compras' | 'indicadores' | 'equipamentos'
  | 'gerenciar_usuarios' | 'relatorios' | 'painel_tv' | 'auditoria' | 'importar_exportar';

export type ModuleKey =
  | 'agenda'
  | 'ajuda'
  | 'dashboard'
  | 'ativos'
  | 'solicitacoes'
  | 'ordens_servico'
  | 'preventivas'
  | 'estoque'
  | 'compras'
  | 'equipe'
  | 'indicadores'
  | 'tpm'
  | 'notificacoes'
  | 'administracao';

export type OwnerModuleKey =
  | 'dashboard'
  | 'empresas'
  | 'planos'
  | 'pagamentos'
  | 'notificacoes'
  | 'auditoria';

export type NotificationType =
  | 'planejada_proxima'
  | 'preventivas_agrupaveis'
  | 'preventiva_atrasada'
  | 'nova_solicitacao'
  | 'os_atribuida'
  | 'os_emergencial'
  | 'estoque_minimo'
  | 'calibracao_vencendo'
  | 'assinatura_vencendo'
  | 'fatura_vencendo'
  | 'empresa_inadimplente'
  | 'teste_acabando'
  | 'nova_empresa';

export type UserNotificationPreferences = Record<NotificationType, boolean>;

export type CompanyStatus = 'ativa' | 'em_teste' | 'suspensa' | 'cancelada' | 'inadimplente';
export type PaymentStatus = 'em_dia' | 'pendente' | 'atrasado' | 'isento';
export type SubscriptionPlanSlug = 'basico' | 'profissional' | 'enterprise';
export type InvoiceStatus = 'pendente' | 'parcial' | 'paga' | 'vencida' | 'cancelada';
export type PaymentMethod = 'pix' | 'boleto' | 'cartao' | 'transferencia';

export interface PlatformSettings {
  overdueDaysToBlock: number;
  trialEndingAlertDays: number;
  invoiceDueAlertDays: number;
}

export interface Invoice {
  id: number;
  companyId: number;
  companyName: string;
  planId: number;
  planName: string;
  referenceMonth: string;
  amount: number;
  paidAmount: number;
  dueDate: string;
  paidAt: string | null;
  paymentMethod: PaymentMethod | null;
  status: InvoiceStatus;
  notes: string;
  createdAt: string;
  deletedAt?: string | null;
}

export interface SubscriptionPlan {
  id: number;
  slug: SubscriptionPlanSlug;
  name: string;
  description: string;
  monthlyPrice: number;
  maxUsers: number;
  maxEquipment: number;
  enabledModules: ModuleKey[];
  active?: boolean;
  deletedAt?: string | null;
}

export interface CompanySettings {
  id: number;
  razaoSocial?: string;
  name: string;
  cnpj: string;
  address?: string;
  city?: string;
  state?: string;
  phone?: string;
  email?: string;
  responsibleName?: string;
  logoUrl?: string;
  primaryColor?: string;
  status?: CompanyStatus;
  planId?: number;
  planName: string;
  monthlyValue?: number;
  billingDueDay?: number;
  trialDays?: number;
  trialEndsAt?: string | null;
  subscriptionStartedAt?: string;
  subscriptionExpiresAt: string;
  paymentStatus?: PaymentStatus;
  plannedAlertDays: number[];
  preventiveMergeWindowDays: number;
  retentionDays: number;
  onboardingCompleted?: boolean;
  onboardingStep?: number;
  /** Aprendizado: desativado por padrão; só o Dono ativa por empresa. */
  learningEnabled?: boolean;
  accessCode?: string;
  operatorBlocks?: Record<string, boolean>;
  operatorNotice?: string;
  operatorWeeklyGoal?: number;
  enabledModules?: ModuleKey[];
  maxUsers?: number;
  maxEquipment?: number;
  usersCount?: number;
  equipmentCount?: number;
  ordersCount?: number;
  daysToExpire?: number;
  expiringSoon?: boolean;
  overdueAmount?: number;
  overdueCount?: number;
  active: boolean;
  createdAt?: string;
}

export interface MonthlyRevenuePoint {
  month: string;
  label: string;
  received: number;
  expected: number;
  overdue: number;
}

export interface OwnerDashboardData {
  metrics: {
    totalCompanies: number;
    activeCompanies: number;
    trialCompanies: number;
    suspendedCompanies: number;
    cancelledCompanies: number;
    overdueCompanies: number;
    mrr: number;
    receivableThisMonth: number;
    receivedThisMonth: number;
    overdueTotal: number;
    newClientsThisMonth: number;
    revenueSeries: MonthlyRevenuePoint[];
    totalUsers: number;
    totalEquipment: number;
  };
  platformSettings: PlatformSettings;
  expiringTrials: Array<{
    id: number;
    name: string;
    planName: string;
    trialEndsAt: string | null;
    daysLeft: number;
  }>;
  overdueCompaniesList: Array<{
    id: number;
    name: string;
    planName: string;
    overdueAmount: number;
    overdueCount: number;
  }>;
  ownerUnreadCount: number;
}

export interface AuditLogItem {
  id: number;
  companyId?: number;
  userId: number | null;
  userName: string;
  entity: string;
  recordId: number;
  action: 'create' | 'update' | 'delete' | 'status' | 'auth' | 'impersonation';
  summary: string;
  viaOwnerAccess?: boolean;
  createdAt: string;
}

export interface ModulePermission {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  approve?: boolean;
}

export interface Profile {
  id: number;
  slug: ProfileSlug;
  name: string;
  description: string;
  permissions: Record<ModuleKey, ModulePermission>;
}

export interface AuthUser {
  id: number;
  companyId: number;
  profileId: number;
  profileSlug: ProfileSlug;
  profileName: string;
  isSuperAdmin?: boolean;
  isDemo?: boolean;
  name: string;
  email: string;
  department: string;
  active: boolean;
  notificationPreferences?: UserNotificationPreferences;
  createdAt: string;
}

export interface TechnicalFieldDefinition {
  key: string;
  label: string;
  unit?: string;
  type: 'text' | 'number' | 'select';
  options?: string[];
  required?: boolean;
}

export interface PlannedPartItem {
  partId: number | null;
  partCode: string;
  description: string;
  quantity: number;
}

export type PreventiveFrequencyKind =
  | 'diaria'
  | 'semanal'
  | 'quinzenal'
  | 'mensal'
  | 'bimestral'
  | 'trimestral'
  | 'semestral'
  | 'anual'
  | 'horas';

export interface DefaultPreventiveTemplate {
  id: string;
  title: string;
  routeType: 'preventiva' | 'inspecao' | 'lubrificacao';
  frequencyKind: PreventiveFrequencyKind;
  intervalValue: number;
  estimatedHours: number;
  tasks: string[];
  plannedParts: PlannedPartItem[];
}

export interface EquipmentType {
  id: number;
  companyId: number;
  name: string;
  description: string;
  icon: string;
  color: string;
  customFields: TechnicalFieldDefinition[];
  defaultPlans: DefaultPreventiveTemplate[];
  createdAt: string;
  deletedAt: string | null;
}

export interface PreventivePlan {
  id: number;
  companyId?: number;
  code: string;
  assetId: number;
  assetTag?: string;
  assetName?: string;
  areaId?: number | null;
  areaName?: string;
  equipmentTypeId?: number | null;
  equipmentTypeName?: string;
  responsibleId: number | null;
  responsibleName?: string;
  teamName?: string;
  title: string;
  routeType: 'preventiva' | 'inspecao' | 'lubrificacao';
  frequencyKind?: PreventiveFrequencyKind;
  frequencyLabel?: string;
  frequencyType: 'dias' | 'horas';
  intervalValue: number;
  leadDays: number;
  estimatedHours?: number;
  firstExecutionAt?: string;
  lastExecutionAt: string | null;
  nextExecutionAt: string;
  rescheduleBase?: 'programada' | 'real';
  upcomingExecutions?: string[];
  tasks: string[];
  plannedParts?: PlannedPartItem[];
  active: boolean;
  daysLeft?: number;
  isOverdue?: boolean;
  isDueSoon?: boolean;
}

export interface DetectedMergeGroup {
  pairKey: string;
  assetId: number;
  assetTag: string;
  assetName: string;
  earliestDate: string;
  latestDate: string;
  gapDays: number;
  plans: Array<{
    id: number;
    code: string;
    title: string;
    frequencyKind: PreventiveFrequencyKind;
    frequencyLabel: string;
    nextExecutionAt: string;
    estimatedHours: number;
    tasksCount: number;
    partsCount: number;
  }>;
  combinedTasks: string[];
  combinedParts: PlannedPartItem[];
  totalEstimatedHours: number;
  message: string;
}

export interface PreventiveMergeHistoryItem {
  id: number;
  companyId: number;
  assetId: number;
  assetTag: string;
  assetName: string;
  planIds: number[];
  planCodes: string[];
  planTitles: string[];
  originalDates: string[];
  targetDate: string;
  mode: 'mais_cedo' | 'mais_tarde' | 'especifica';
  workOrderId: number;
  workOrderCode: string;
  mergedByUserId: number;
  mergedByName: string;
  createdAt: string;
}

export interface PreventiveMergeData {
  assetId: number;
  planIds: number[];
  planCodes: string[];
  suggestedDate: string;
  decision: 'pendente' | 'juntas' | 'separadas';
  combinedWorkOrderId?: number | null;
  combinedWorkOrderCode?: string | null;
  decidedAt?: string | null;
  decidedByName?: string | null;
}

export interface NotificationItem {
  id: number;
  companyId: number;
  type: NotificationType;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  moduleLink: ModuleKey | OwnerModuleKey;
  targetEntityId?: number | null;
  assetId?: number | null;
  assetTag?: string | null;
  assetName?: string | null;
  superAdminOnly?: boolean;
  read: boolean;
  mergeData?: PreventiveMergeData | null;
  createdAt: string;
}

export const FREQUENCY_KIND_META: Record<
  PreventiveFrequencyKind,
  { label: string; badgeClass: string; calendarClass: string; defaultDays: number }
> = {
  diaria: {
    label: 'Diária',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    calendarClass: 'bg-sky-100 text-sky-800 border-sky-300',
    defaultDays: 1,
  },
  semanal: {
    label: 'Semanal',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    calendarClass: 'bg-blue-100 text-blue-800 border-blue-300',
    defaultDays: 7,
  },
  quinzenal: {
    label: 'Quinzenal',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    calendarClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    defaultDays: 15,
  },
  mensal: {
    label: 'Mensal',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    calendarClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    defaultDays: 30,
  },
  bimestral: {
    label: 'Bimestral',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
    calendarClass: 'bg-teal-100 text-teal-800 border-teal-300',
    defaultDays: 60,
  },
  trimestral: {
    label: 'Trimestral',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    calendarClass: 'bg-amber-100 text-amber-900 border-amber-300',
    defaultDays: 90,
  },
  semestral: {
    label: 'Semestral',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    calendarClass: 'bg-orange-100 text-orange-900 border-orange-300',
    defaultDays: 180,
  },
  anual: {
    label: 'Anual',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    calendarClass: 'bg-purple-100 text-purple-900 border-purple-300',
    defaultDays: 365,
  },
  horas: {
    label: 'Horímetro',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    calendarClass: 'bg-slate-200 text-slate-800 border-slate-400',
    defaultDays: 30,
  },
};

export const COMPANY_STATUS_LABELS: Record<CompanyStatus, { label: string; color: string }> = {
  ativa: { label: 'Ativa', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  em_teste: { label: 'Em Teste', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  suspensa: { label: 'Suspensa', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  inadimplente: { label: 'Inadimplente', color: 'bg-red-50 text-red-700 border-red-200' },
  cancelada: { label: 'Cancelada', color: 'bg-slate-100 text-slate-600 border-slate-300' },
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, { label: string; color: string }> = {
  em_dia: { label: 'Em Dia', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pendente: { label: 'Pendente', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  atrasado: { label: 'Atrasado', color: 'bg-red-50 text-red-700 border-red-200' },
  isento: { label: 'Isento', color: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, { label: string; color: string }> = {
  paga: { label: 'Paga', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pendente: { label: 'Pendente', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  parcial: { label: 'Parcial', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  vencida: { label: 'Vencida', color: 'bg-red-50 text-red-700 border-red-200' },
  cancelada: { label: 'Cancelada', color: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  boleto: 'Boleto',
  cartao: 'Cartão',
  transferencia: 'Transferência',
};

export const CLIENT_NOTIFICATION_TYPES: NotificationType[] = [
  'os_emergencial',
  'preventiva_atrasada',
  'preventivas_agrupaveis',
  'planejada_proxima',
  'os_atribuida',
  'nova_solicitacao',
  'estoque_minimo',
  'calibracao_vencendo',
];

export const OWNER_NOTIFICATION_TYPES: NotificationType[] = [
  'empresa_inadimplente',
  'fatura_vencendo',
  'teste_acabando',
  'nova_empresa',
  'assinatura_vencendo',
];

export const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  { label: string; description: string }
> = {
  os_emergencial: {
    label: 'OS Emergencial',
    description: 'Abertura imediata de ordem de serviço emergencial (alerta vermelho)',
  },
  preventiva_atrasada: {
    label: 'Preventiva Atrasada',
    description: 'Lembrete diário de planos preventivos vencidos até execução ou reagendamento',
  },
  preventivas_agrupaveis: {
    label: 'Agrupar Preventivas',
    description: 'Sugestão para juntar preventivas próximas do mesmo equipamento',
  },
  planejada_proxima: {
    label: 'Planejada Próxima',
    description: 'Avisos antecipados de manutenções preventivas e OS planejadas',
  },
  os_atribuida: {
    label: 'OS Atribuída',
    description: 'Novas ordens de serviço atribuídas diretamente ao responsável',
  },
  nova_solicitacao: {
    label: 'Solicitação de Serviço',
    description: 'Abertura de chamados da produção e atualizações de status',
  },
  estoque_minimo: {
    label: 'Estoque Mínimo',
    description: 'Peças que atingiram ou ficaram abaixo do estoque mínimo',
  },
  calibracao_vencendo: {
    label: 'Calibração / Certificação',
    description: 'Certificações técnicas (NR-10/NR-12/NR-35) ou calibrações próximas do vencimento',
  },
  assinatura_vencendo: {
    label: 'Assinatura da Empresa',
    description: 'Aviso de vencimento de assinatura do plano (Painel do Dono)',
  },
  fatura_vencendo: {
    label: 'Fatura Vencendo',
    description: 'Cobranças mensais próximas do vencimento (Painel do Dono)',
  },
  empresa_inadimplente: {
    label: 'Empresa Inadimplente',
    description: 'Aviso crítico quando uma empresa é bloqueada por atraso (Painel do Dono)',
  },
  teste_acabando: {
    label: 'Teste Gratuito Acabando',
    description: 'Aviso quando o período de avaliação de um cliente está terminando (Painel do Dono)',
  },
  nova_empresa: {
    label: 'Nova Empresa Cliente',
    description: 'Registro de novos clientes cadastrados na plataforma (Painel do Dono)',
  },
};

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value || 0));
}

export function formatDateBR(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const raw = String(isoOrDate).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) {
    return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hh}:${mm}`;
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };
  const csv = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ].join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const ASSET_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  operando: { label: 'Operando', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  parado: { label: 'Parado', color: 'bg-red-50 text-red-700 border-red-200' },
  em_manutencao: { label: 'Em Manutenção', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  desativado: { label: 'Desativado', color: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const WO_TYPE_LABELS: Record<string, string> = {
  corretiva_emergencial: 'Corretiva Emergencial',
  corretiva_planejada: 'Corretiva Planejada',
  preventiva: 'Preventiva',
  preditiva: 'Preditiva',
  inspecao: 'Inspeção',
  melhoria: 'Melhoria',
  parada_programada: 'Parada Programada',
};

export const WO_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  aberta: { label: 'Aberta', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  planejada: { label: 'Planejada', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  programada: { label: 'Programada', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  em_execucao: { label: 'Em Execução', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  pausada: { label: 'Pausada', color: 'bg-orange-50 text-orange-700 border-orange-200' },
  aguardando_peca: { label: 'Aguard. Peça', color: 'bg-red-50 text-red-700 border-red-200' },
  aguardando_terceiro: { label: 'Aguard. Terceiro', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  concluida: { label: 'Concluída', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cancelada: { label: 'Cancelada', color: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export const PRIORITY_LABELS: Record<string, { label: string; color: string }> = {
  baixa: { label: 'Baixa', color: 'bg-slate-100 text-slate-600 border-slate-200' },
  media: { label: 'Média', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  alta: { label: 'Alta', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  emergencial: { label: 'Emergencial', color: 'bg-red-50 text-red-700 border-red-200' },
  critica: { label: 'Crítica', color: 'bg-red-50 text-red-700 border-red-200' },
};

export const MODULE_META: Array<{ key: ModuleKey; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'ativos', label: 'Ativos / Equipamentos' },
  { key: 'solicitacoes', label: 'Solicitações' },
  { key: 'ordens_servico', label: 'Ordens de Serviço' },
  { key: 'preventivas', label: 'Planejadas' },
  { key: 'estoque', label: 'Estoque' },
  { key: 'compras', label: 'Compras' },
  { key: 'equipe', label: 'Equipe' },
  { key: 'indicadores', label: 'Indicadores' },
  { key: 'tpm', label: 'TPM / Melhoria' },
  { key: 'notificacoes', label: 'Notificações' },
  { key: 'administracao', label: 'Administração' },
];


// --- Sistemas de aprendizado (desativados por padrão) ---
export type LearningConfidence = 'baixa' | 'media' | 'alta';

export interface LearningFactor {
  label: string;
  value: string;
  points?: number;
  maxPoints?: number;
}

export interface LearningSuggestion {
  id: number;
  companyId: number;
  kind: 'risco_falha' | 'causa_solucao' | 'intervalo_preventivo';
  assetTag?: string | null;
  planCode?: string | null;
  workOrderCode?: string | null;
  title: string;
  summary: string;
  explanation: string[];
  factors: LearningFactor[];
  confidence: LearningConfidence;
  confidenceReason: string;
  dataUsed: string[];
  score?: number | null;
  level?: 'baixo' | 'medio' | 'alto' | null;
  suggestedAction: string;
  currentIntervalDays?: number | null;
  suggestedIntervalDays?: number | null;
  status: 'pendente' | 'aceita' | 'recusada';
  decidedByName?: string | null;
  decidedAt?: string | null;
  decisionNote?: string;
  appliedAt?: string | null;
  createdAt: string;
}

export interface FailureRisk {
  assetId: number;
  assetTag: string;
  assetName: string;
  criticality: string;
  score: number;
  level: 'baixo' | 'medio' | 'alto';
  failuresCount: number;
  mtbfDays: number | null;
  daysSinceLastFailure: number | null;
  recentFailures90d: number;
  overduePreventives: number;
  factors: LearningFactor[];
  explanation: string[];
  confidence: LearningConfidence;
  confidenceReason: string;
  dataUsed: string[];
  suggestedAction: string;
}

export interface IntervalAnalysis {
  planId: number;
  planCode: string;
  planTitle: string;
  assetTag: string;
  currentIntervalDays: number;
  executions: number;
  failuresBetween: number;
  noFindingExecutions: number;
  lateExecutions: number;
  sufficient: boolean;
  reason: string;
  recommendation: 'manter' | 'encurtar' | 'alongar' | null;
  suggestedIntervalDays: number | null;
  explanation: string[];
  impact: string | null;
  confidence: LearningConfidence;
  confidenceReason: string;
  dataUsed: string[];
}

export interface SimilarCase {
  workOrderId: number;
  code: string;
  assetTag: string;
  similarity: number;
  reasons: string[];
  symptom: string;
  rootCause: string;
  actionTaken: string;
  downtimeHours: number;
  totalCost: number;
  completedAt: string | null;
}

export interface CauseSuggestionResult {
  sufficient: boolean;
  message: string;
  similarCount: number;
  confidence: LearningConfidence;
  confidenceReason: string;
  dataUsed: string[];
  suggestions: Array<{
    cause: string;
    occurrences: number;
    sharePercent: number;
    actions: Array<{ action: string; occurrences: number }>;
    avgDowntimeHours: number;
    avgCost: number;
    examples: SimilarCase[];
  }>;
}
