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

export type CompanyStatus = 'ativa' | 'em_teste' | 'inadimplente' | 'suspensa' | 'cancelada';
export type PaymentStatus = 'em_dia' | 'pendente' | 'atrasado' | 'isento';
export type SubscriptionPlanSlug = 'basico' | 'profissional' | 'enterprise' | string;

export type InvoiceStatus = 'paga' | 'pendente' | 'vencida' | 'parcial' | 'cancelada';
export type PaymentMethod = 'pix' | 'boleto' | 'cartao' | 'transferencia';

export interface PlatformSettings {
  overdueDaysToBlock: number; // padrão 5 dias
  trialEndingAlertDays: number; // padrão 5 dias
  invoiceDueAlertDays: number; // padrão 5 dias
}

export interface Invoice {
  id: number;
  companyId: number;
  companyName: string;
  planId: number;
  planName: string;
  referenceMonth: string; // YYYY-MM
  amount: number;
  paidAmount: number;
  dueDate: string; // YYYY-MM-DD
  paidAt: string | null; // YYYY-MM-DD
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

export interface Company {
  id: number;
  razaoSocial: string;
  name: string; // Nome fantasia
  cnpj: string;
  address: string;
  city: string;
  state: string; // UF
  phone: string;
  email: string;
  responsibleName: string;
  logoUrl: string;
  primaryColor: string;
  status: CompanyStatus;
  planId: number;
  planName: string;
  monthlyValue: number;
  billingDueDay: number; // 1..28
  trialDays: number;
  trialEndsAt?: string | null; // YYYY-MM-DD
  subscriptionStartedAt: string; // YYYY-MM-DD
  subscriptionExpiresAt: string; // YYYY-MM-DD
  paymentStatus: PaymentStatus;
  plannedAlertDays: number[]; // ex: [7, 1, 0]
  preventiveMergeWindowDays: number; // padrão 7
  retentionDays: number; // >= 90
  onboardingCompleted: boolean;
  onboardingStep: number; // 1..5
  /**
   * Sistemas de aprendizado (risco de falha, causa/solução, intervalo preventivo).
   * DESATIVADO por padrão para todas as empresas, inclusive demo.
   * Só o Dono do Sistema ativa, por empresa, no Painel do Dono.
   */
  learningEnabled?: boolean;
  accessCode?: string;
  operatorBlocks?: Record<string, boolean>;
  operatorNotice?: string;
  operatorWeeklyGoal?: number;
  active: boolean;
  createdAt: string;
  deletedAt?: string | null;
}

export interface PasswordInviteToken {
  id: number;
  companyId: number;
  userId: number;
  email: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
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

export interface User {
  id: number;
  companyId: number; // 0 para o Dono do Sistema (Super Administrador)
  profileId: number;
  isSuperAdmin?: boolean;
  isDemo?: boolean;
  name: string;
  email: string;
  passwordHash: string;
  department: string;
  active: boolean;
  notificationPreferences?: UserNotificationPreferences;
  username?: string;
  pinHash?: string;
  pinFailedAttempts?: number;
  pinLockedUntil?: string | null;
  featurePermissions?: Partial<Record<FeatureKey, boolean>>;
  unitIds?: number[];
  mustChangePassword?: boolean;
  temporaryPasswordExpiresAt?: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface Area {
  id: number;
  companyId?: number;
  code: string;
  name: string;
  description: string;
  deletedAt: string | null;
}

export interface CostCenter {
  id: number;
  companyId?: number;
  code: string;
  name: string;
  areaId: number | null;
  monthlyBudget: number;
  deletedAt: string | null;
}

export interface Specialty {
  id: number;
  companyId?: number;
  code: string;
  name: string;
  deletedAt: string | null;
}

export interface FailureType {
  id: number;
  companyId?: number;
  code: string;
  name: string;
  category: string;
  deletedAt: string | null;
}

export interface FailureCause {
  id: number;
  companyId?: number;
  code: string;
  name: string;
  deletedAt: string | null;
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

export type HierarchyLevel = 'planta' | 'area' | 'linha' | 'maquina' | 'componente';
export type Criticality = 'A' | 'B' | 'C';
export type AssetStatus = 'operando' | 'parado' | 'em_manutencao' | 'desativado';

export interface Asset {
  id: number;
  companyId?: number;
  equipmentTypeId?: number | null;
  parentId: number | null;
  areaId: number | null;
  costCenterId: number | null;
  responsibleId: number | null;
  hierarchyLevel: HierarchyLevel;
  tag: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  year: number;
  location: string;
  criticality: Criticality;
  status: AssetStatus;
  operatingHours: number;
  acquisitionValue: number;
  technicalSpecs?: Record<string, string | number>;
  qrCodePayload: string;
  unitId?: number | null;
  hourMeter?: number;
  warrantyUntil?: string | null;
  sensorSimulation?: { vibrationMmS: number; temperatureC: number; updatedAt: string; simulated: true };
  createdAt: string;
  deletedAt: string | null;
}

export interface AssetDocument {
  id: number;
  companyId?: number;
  assetId: number;
  title: string;
  docType: 'manual' | 'esquema_eletrico' | 'foto' | 'desenho' | 'certificado';
  fileUrl: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface AssetSparePart {
  id: number;
  companyId?: number;
  assetId: number;
  partId: number;
  standardQty: number;
}

export interface Technician {
  id: number;
  companyId?: number;
  userId: number | null;
  specialtyId: number;
  name: string;
  registrationCode: string;
  shift: '1º Turno' | '2º Turno' | '3º Turno' | 'Administrativo';
  hourlyCost: number;
  skills: string[];
  active: boolean;
  deletedAt: string | null;
}

export interface TechnicianCertification {
  id: number;
  companyId?: number;
  technicianId: number;
  name: string;
  code: string;
  issuedAt: string;
  expiresAt: string;
  deletedAt: string | null;
}

export interface OnCallSchedule {
  id: number;
  companyId?: number;
  technicianId: number;
  startDate: string;
  endDate: string;
  shift: string;
  notes: string;
  deletedAt: string | null;
}

export type RequestUrgency = 'baixa' | 'media' | 'alta' | 'critica';
export type ProductionImpact = 'sem_impacto' | 'reducao_velocidade' | 'parada_parcial' | 'parada_total';
export type RequestStatus = 'aberta' | 'em_analise' | 'aprovada' | 'rejeitada';

export interface ServiceRequest {
  id: number;
  companyId?: number;
  code: string;
  assetId: number;
  requesterId: number;
  description: string;
  photoUrl: string;
  urgency: RequestUrgency;
  productionImpact: ProductionImpact;
  status: RequestStatus;
  rejectionReason: string;
  reviewedBy: number | null;
  workOrderId: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type WorkOrderType =
  | 'corretiva_emergencial'
  | 'corretiva_planejada'
  | 'preventiva'
  | 'preditiva'
  | 'inspecao'
  | 'melhoria'
  | 'parada_programada';

export type WorkOrderPriority = 'baixa' | 'media' | 'alta' | 'emergencial';

export type WorkOrderStatus =
  | 'aberta'
  | 'planejada'
  | 'programada'
  | 'em_execucao'
  | 'pausada'
  | 'aguardando_parecer'
  | 'aguardando_peca'
  | 'aguardando_terceiro'
  | 'concluida'
  | 'cancelada';

export interface WorkOrderChecklistItem {
  id: number;
  companyId?: number;
  workOrderId: number;
  label: string;
  checked: boolean;
  evidencePhotoUrl: string;
  sortOrder: number;
}

export interface WorkOrderLaborLog {
  id: number;
  companyId?: number;
  workOrderId: number;
  technicianId: number;
  startedAt: string;
  endedAt: string;
  hours: number;
  calculatedCost: number;
}

export interface WorkOrder {
  id: number;
  companyId?: number;
  code: string;
  assetId: number;
  requestId: number | null;
  requesterId: number | null;
  responsibleId: number | null;
  specialtyId: number | null;
  sourcePlanIds?: number[];
  sourcePlanCodes?: string[];
  plannedParts?: PlannedPartItem[];
  orderType: WorkOrderType;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  description: string;
  teamName: string;
  dueDate: string;
  estimatedHours: number;
  actualHours: number;
  downtimeHours: number;
  symptom: string;
  failureMode: string;
  rootCause: string;
  actionTaken: string;
  noPartsUsedConfirmed?: boolean;
  laborCost: number;
  partsCost: number;
  thirdPartyCost: number;
  totalCost: number;
  openedAt: string;
  completedAt: string | null;
  scheduledAt?: string;
  executionStartedAt?: string | null;
  executionFinishedAt?: string | null;
  executedByUserId?: number | null;
  executedByName?: string;
  executionPauses?: Array<{ pausedAt: string; resumedAt: string | null; reason: string; byUserId: number; byName: string }>;
  technicalReport?: string;
  reportByUserId?: number | null;
  reportByName?: string;
  failureCode?: string;
  fiveWhys?: string[];
  downtimeStartedAt?: string | null;
  downtimeEndedAt?: string | null;
  downtimeImpact?: string;
  photos?: Array<{ id: string; kind: 'defeito' | 'servico_pronto' | 'evidencia'; dataUrl: string; byUserId: number; byName: string; createdAt: string }>;
  signature?: { receiverName: string; dataUrl: string; signedAt: string; recordedByUserId: number; recordedByName: string } | null;
  safetyPermit?: { critical: boolean; loto: boolean; epi: boolean; areaIsolated: boolean; confirmedByUserId?: number; confirmedByName?: string; confirmedAt?: string };
  instrumentId?: number | null;
  rescheduleHistory?: Array<{ changedAt: string; changedByUserId: number; changedByName: string; changedByProfile: string; previousDate: string; newDate: string; reason: string; previousResponsibleId: number | null; newResponsibleId: number | null; viaOwnerAccess?: boolean }>;
  deletedAt: string | null;
}

export interface Part {
  id: number;
  companyId?: number;
  code: string;
  description: string;
  unit: string;
  manufacturer: string;
  unitCost: number;
  physicalLocation: string;
  balance: number;
  minStock: number;
  maxStock: number;
  reorderPoint: number;
  abcClass: 'A' | 'B' | 'C';
  lastMovementAt: string | null;
  warrantyUntil?: string | null;
  deletedAt: string | null;
}

export interface StockMovement {
  id: number;
  companyId?: number;
  partId: number;
  workOrderId: number | null;
  userId: number | null;
  movementType: 'entrada' | 'saida_os' | 'devolucao' | 'ajuste';
  quantity: number;
  unitCost: number;
  notes: string;
  createdAt: string;
}

export interface PartReservation {
  id: number;
  companyId?: number;
  partId: number;
  workOrderId: number;
  quantity: number;
  status: 'reservada' | 'atendida' | 'cancelada';
  createdAt: string;
}

export interface PreventivePlan {
  id: number;
  companyId?: number;
  code: string;
  assetId: number;
  responsibleId: number | null;
  teamName?: string;
  title: string;
  routeType: 'preventiva' | 'inspecao' | 'lubrificacao';
  frequencyKind?: PreventiveFrequencyKind;
  frequencyType: 'dias' | 'horas';
  intervalValue: number;
  leadDays: number;
  estimatedHours?: number;
  firstExecutionAt?: string;
  lastExecutionAt: string | null;
  nextExecutionAt: string;
  rescheduleBase?: 'programada' | 'real';
  tasks: string[];
  plannedParts?: PlannedPartItem[];
  active: boolean;
  hourMeterInterval?: number | null;
  lastHourMeter?: number | null;
  nextHourMeter?: number | null;
  deletedAt: string | null;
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

export interface DismissedMergePair {
  id: number;
  companyId: number;
  pairKey: string;
  assetId: number;
  planIds: number[];
  dismissedByName: string;
  createdAt: string;
}

export interface Supplier {
  id: number;
  companyId?: number;
  name: string;
  cnpj: string;
  contactName: string;
  phone: string;
  email: string;
  avgLeadTimeDays: number;
  rating: number;
  deletedAt: string | null;
}

export type PurchaseStatus =
  | 'solicitacao'
  | 'cotacao'
  | 'aprovacao'
  | 'pedido'
  | 'recebimento'
  | 'concluido';

export interface PurchaseRequest {
  id: number;
  companyId?: number;
  code: string;
  partId: number;
  workOrderId: number | null;
  supplierId: number | null;
  requesterId: number | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  status: PurchaseStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface FailureAnalysisAction {
  id: string;
  action: string;
  owner: string;
  dueDate: string;
  status: 'pendente' | 'em_andamento' | 'concluida';
}

export interface FailureAnalysis {
  id: number;
  companyId?: number;
  code: string;
  workOrderId: number | null;
  assetId: number;
  responsibleId: number | null;
  problemStatement: string;
  whys: string[];
  actionPlans: FailureAnalysisAction[];
  status: 'em_andamento' | 'concluida';
  createdAt: string;
  deletedAt: string | null;
}

export interface TpmTag {
  id: number;
  companyId?: number;
  code: string;
  assetId: number;
  reporterId: number | null;
  assignedToId: number | null;
  tagColor: 'vermelha' | 'azul' | 'amarela';
  category: string;
  description: string;
  photoUrl: string;
  status: 'aberta' | 'em_tratamento' | 'resolvida';
  correctiveAction: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface TpmAutonomousRoutine {
  id: number;
  companyId?: number;
  assetId: number;
  title: string;
  frequency: 'diaria' | 'semanal' | 'mensal';
  lilaSteps: Array<{ step: string; category: 'Limpeza' | 'Inspeção' | 'Lubrificação' | 'Aperto'; ok: boolean }>;
  lastExecutedAt: string | null;
  executorId: number | null;
  deletedAt: string | null;
}

export interface TpmOpl {
  id: number;
  companyId?: number;
  code: string;
  assetId: number | null;
  authorId: number | null;
  title: string;
  category: 'conhecimento_basico' | 'caso_melhoria' | 'caso_problema';
  keyPoint: string;
  description: string;
  safetyAlert: string;
  createdAt: string;
  deletedAt: string | null;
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
  companyId: number; // 0 para notificações exclusivas do Dono
  type: NotificationType;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  moduleLink: string;
  targetEntityId?: number | null;
  assetId?: number | null;
  assetTag?: string | null;
  assetName?: string | null;
  targetUserIds?: number[];
  targetRoles?: ProfileSlug[];
  superAdminOnly?: boolean;
  readByUserIds: number[];
  dedupeKey?: string;
  mergeData?: PreventiveMergeData | null;
  createdAt: string;
}

export interface AuditLog {
  id: number;
  companyId?: number; // 0 para eventos globais do Dono
  userId: number | null;
  userName: string;
  entity: string;
  recordId: number;
  action: 'create' | 'update' | 'delete' | 'status' | 'auth' | 'impersonation';
  summary: string;
  viaOwnerAccess?: boolean;
  beforeData: unknown;
  afterData: unknown;
  createdAt: string;
}

export type LearningSuggestionKind = 'risco_falha' | 'causa_solucao' | 'intervalo_preventivo';
export type LearningConfidence = 'baixa' | 'media' | 'alta';
export type LearningSuggestionStatus = 'pendente' | 'aceita' | 'recusada';

export interface LearningFactor {
  label: string;
  value: string;
  points?: number;
  maxPoints?: number;
}

/**
 * Sugestão gerada pelos sistemas de aprendizado + decisão humana registrada.
 * Nada é aplicado automaticamente: aceitar/recusar é sempre ação de uma pessoa.
 */
export interface LearningSuggestion {
  id: number;
  companyId: number;
  kind: LearningSuggestionKind;
  dedupeKey: string;
  assetId?: number | null;
  assetTag?: string | null;
  assetName?: string | null;
  planId?: number | null;
  planCode?: string | null;
  workOrderId?: number | null;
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
  status: LearningSuggestionStatus;
  decidedByUserId?: number | null;
  decidedByName?: string | null;
  decidedAt?: string | null;
  decisionNote?: string;
  appliedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface CompanyUnit { id:number; companyId:number; code:string; name:string; city?:string; active:boolean; deletedAt:string|null }
export interface Instrument { id:number; companyId:number; code:string; name:string; calibrationDueAt:string; lastCalibrationAt?:string|null; active:boolean; deletedAt:string|null }
export interface ServiceContract { id:number; companyId:number; supplierId:number|null; supplierName:string; title:string; slaHours:number; startsAt:string; endsAt:string; active:boolean; deletedAt:string|null }
export interface ExternalCall { id:number; companyId:number; contractId:number; code:string; title:string; status:'aberto'|'em_atendimento'|'concluido'|'cancelado'; openedAt:string; dueAt:string; completedAt?:string|null; createdByUserId:number; createdByName:string; deletedAt:string|null }

export type ApiScope = 'assets:read'|'work_orders:read'|'work_orders:create'|'parts:read'|'preventives:read'|'reliability:read';
export type WebhookEvent = 'work_order.created'|'work_order.completed'|'preventive.due'|'stock.low';
export interface ApiKey { id:number; companyId:number; name:string; prefix:string; keyHash:string; scopes:ApiScope[]; createdByUserId:number; createdByName:string; createdAt:string; lastUsedAt?:string|null; expiresAt?:string|null; revokedAt?:string|null; deletedAt:string|null }
export interface WebhookEndpoint { id:number; companyId:number; name:string; url:string; secretHash:string; events:WebhookEvent[]; active:boolean; createdByUserId:number; createdByName:string; createdAt:string; lastDeliveryAt?:string|null; lastStatus?:number|null; deletedAt:string|null }
export interface WebhookDelivery { id:number; companyId:number; endpointId:number; event:WebhookEvent; eventId:string; status:'pending'|'delivered'|'failed'; attempts:number; responseStatus?:number|null; error?:string|null; payload:Record<string,unknown>; createdAt:string; deliveredAt?:string|null; deletedAt:string|null }
export interface OfflineReceipt { id:number; companyId:number; clientMutationId:string; userId:number; userName:string; action:string; workOrderId:number; status:'applied'|'conflict'|'rejected'; message:string; clientCreatedAt:string; receivedAt:string; deletedAt:string|null }
export interface DatabaseState {
  platformSettings: PlatformSettings;
  subscriptionPlans: SubscriptionPlan[];
  companies: Company[];
  invoices: Invoice[];
  passwordInviteTokens: PasswordInviteToken[];
  profiles: Profile[];
  users: User[];
  areas: Area[];
  costCenters: CostCenter[];
  specialties: Specialty[];
  failureTypes: FailureType[];
  failureCauses: FailureCause[];
  equipmentTypes: EquipmentType[];
  assets: Asset[];
  assetDocuments: AssetDocument[];
  assetSpareParts: AssetSparePart[];
  technicians: Technician[];
  technicianCertifications: TechnicianCertification[];
  onCallSchedules: OnCallSchedule[];
  serviceRequests: ServiceRequest[];
  workOrders: WorkOrder[];
  workOrderChecklistItems: WorkOrderChecklistItem[];
  workOrderLaborLogs: WorkOrderLaborLog[];
  parts: Part[];
  stockMovements: StockMovement[];
  partReservations: PartReservation[];
  preventivePlans: PreventivePlan[];
  preventiveMergeHistory: PreventiveMergeHistoryItem[];
  dismissedMergePairs: DismissedMergePair[];
  suppliers: Supplier[];
  purchaseRequests: PurchaseRequest[];
  failureAnalyses: FailureAnalysis[];
  tpmTags: TpmTag[];
  tpmAutonomousRoutines: TpmAutonomousRoutine[];
  tpmOpls: TpmOpl[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  learningSuggestions: LearningSuggestion[];
  companyUnits: CompanyUnit[];
  instruments: Instrument[];
  serviceContracts: ServiceContract[];
  externalCalls: ExternalCall[];
  apiKeys: ApiKey[];
  webhookEndpoints: WebhookEndpoint[];
  webhookDeliveries: WebhookDelivery[];
  offlineReceipts: OfflineReceipt[];
  adminClaimed: boolean;
}
