import type {
  Area,
  Asset,
  AssetDocument,
  AssetSparePart,
  AuditLog,
  Company,
  CostCenter,
  DatabaseState,
  DismissedMergePair,
  EquipmentType,
  FailureAnalysis,
  FailureCause,
  FailureType,
  Invoice,
  ModuleKey,
  ModulePermission,
  NotificationItem,
  OnCallSchedule,
  Part,
  PartReservation,
  PasswordInviteToken,
  PlatformSettings,
  PreventiveMergeHistoryItem,
  PreventivePlan,
  Profile,
  ProfileSlug,
  PurchaseRequest,
  ServiceRequest,
  Specialty,
  StockMovement,
  SubscriptionPlan,
  Supplier,
  Technician,
  TechnicianCertification,
  TpmAutonomousRoutine,
  TpmOpl,
  TpmTag,
  User,
  WorkOrder,
  WorkOrderChecklistItem,
  WorkOrderLaborLog,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderType,
} from './types.ts';
import { syncInvoicesAndOverdueStatus } from './billing.ts';
import { calculateAbcClassification, calculateWorkOrderCost, round2 } from './calculations.ts';
import { defaultNotificationPreferences, syncAutomaticNotifications } from './notifications.ts';
import { inferFrequencyKind } from './planning.ts';
import { dateOnlyInSaoPaulo, isDemoMode } from './config.ts';
import { hashPassword } from './auth.ts';
import {
  createPool,
  loadState,
  persistState,
  runMigrations,
  validateTenantState,
  type PoolLike,
  type Queryable,
} from './persistence.ts';


function makePerm(
  view: boolean,
  create = false,
  edit = false,
  del = false,
  approve = false,
): ModulePermission {
  return { view, create, edit, delete: del, approve };
}

function buildDefaultProfiles(): Profile[] {
  const full = makePerm(true, true, true, true, true);
  const readOnly = makePerm(true, false, false, false, false);
  const none = makePerm(false, false, false, false, false);

  const createMatrix = (
    overrides: Partial<Record<ModuleKey, ModulePermission>>,
  ): Record<ModuleKey, ModulePermission> => ({
    agenda: readOnly,
    ajuda: readOnly,
    dashboard: readOnly,
    ativos: readOnly,
    solicitacoes: readOnly,
    ordens_servico: readOnly,
    preventivas: readOnly,
    estoque: readOnly,
    compras: readOnly,
    equipe: readOnly,
    indicadores: readOnly,
    tpm: readOnly,
    notificacoes: makePerm(true, false, true, false, false),
    administracao: none,
    ...overrides,
  });

  return [
    {
      id: 1,
      slug: 'admin',
      name: 'Administrador da Empresa',
      description: 'Acesso total à própria empresa, usuários, permissões e auditoria.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: full,
        ativos: full,
        solicitacoes: full,
        ordens_servico: full,
        preventivas: full,
        estoque: full,
        compras: full,
        equipe: full,
        indicadores: full,
        tpm: full,
        notificacoes: full,
        administracao: full,
      }),
    },
    {
      id: 2,
      slug: 'gestor',
      name: 'Gestor de Manutenção',
      description: 'Dashboards, indicadores, aprovações de compras e OS e relatórios.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: readOnly,
        ativos: makePerm(true, true, true, false, true),
        solicitacoes: makePerm(true, true, true, false, true),
        ordens_servico: makePerm(true, true, true, false, true),
        preventivas: makePerm(true, true, true, false, true),
        estoque: readOnly,
        compras: makePerm(true, true, true, false, true),
        equipe: makePerm(true, true, true, false, true),
        indicadores: makePerm(true, true, true, false, true),
        tpm: makePerm(true, true, true, false, true),
        administracao: readOnly,
      }),
    },
    {
      id: 3,
      slug: 'pcm',
      name: 'PCM / Planejador',
      description: 'Planos preventivos, programação semanal, reservas e backlog.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: readOnly,
        ativos: makePerm(true, true, true, false, false),
        solicitacoes: makePerm(true, true, true, false, true),
        ordens_servico: makePerm(true, true, true, false, true),
        preventivas: makePerm(true, true, true, true, true),
        estoque: makePerm(true, false, true, false, false),
        compras: makePerm(true, true, false, false, false),
        equipe: makePerm(true, false, true, false, false),
        indicadores: makePerm(true, true, true, false, false),
        tpm: makePerm(true, true, true, false, false),
        administracao: none,
      }),
    },
    {
      id: 4,
      slug: 'supervisor',
      name: 'Supervisor',
      description: 'Distribui equipe, aprova solicitações e acompanha ordens de serviço.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: readOnly,
        ativos: makePerm(true, false, true, false, false),
        solicitacoes: makePerm(true, true, true, false, true),
        ordens_servico: makePerm(true, true, true, false, true),
        preventivas: makePerm(true, false, true, false, false),
        estoque: readOnly,
        compras: makePerm(true, true, false, false, false),
        equipe: makePerm(true, true, true, false, false),
        indicadores: makePerm(true, true, true, false, false),
        tpm: makePerm(true, true, true, false, true),
        administracao: none,
      }),
    },
    {
      id: 5,
      slug: 'tecnico',
      name: 'Técnico',
      description: 'Executa OS, aponta horas, baixa peças e preenche checklist.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: readOnly,
        ativos: readOnly,
        solicitacoes: makePerm(true, true, false, false, false),
        ordens_servico: makePerm(true, false, true, false, true),
        preventivas: makePerm(true, false, true, false, false),
        estoque: makePerm(true, false, false, false, false),
        compras: none,
        equipe: readOnly,
        indicadores: readOnly,
        tpm: makePerm(true, true, true, false, false),
        administracao: none,
      }),
    },
    {
      id: 6,
      slug: 'operador',
      name: 'Operador / Solicitante',
      description: 'Abre solicitações de serviço, etiquetas TPM e acompanha status.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: none,
        ativos: readOnly,
        solicitacoes: makePerm(true, true, false, false, false),
        ordens_servico: readOnly,
        preventivas: none,
        estoque: none,
        compras: none,
        equipe: none,
        indicadores: none,
        tpm: makePerm(true, true, false, false, false),
        administracao: none,
      }),
    },
    {
      id: 7,
      slug: 'almoxarife',
      name: 'Almoxarife',
      description: 'Controla estoque, movimentações, inventário e compras.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: readOnly,
        ativos: readOnly,
        solicitacoes: none,
        ordens_servico: readOnly,
        preventivas: none,
        estoque: makePerm(true, true, true, true, true),
        compras: makePerm(true, true, true, false, true),
        equipe: none,
        indicadores: readOnly,
        tpm: none,
        administracao: none,
      }),
    },
    {
      id: 8,
      slug: 'super_admin',
      name: 'Dono do Sistema',
      description: 'Acesso exclusivo ao Painel do Dono: empresas clientes, planos, faturas e acesso assistido ao ERP.',
      permissions: createMatrix({
        agenda: readOnly,
        ajuda: readOnly,
        dashboard: full,
        ativos: full,
        solicitacoes: full,
        ordens_servico: full,
        preventivas: full,
        estoque: full,
        compras: full,
        equipe: full,
        indicadores: full,
        tpm: full,
        notificacoes: full,
        administracao: full,
      }),
    },
  ];
}

function saoPauloTodayUtc(): Date {
  const [y, m, d] = dateOnlyInSaoPaulo().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function daysOffsetISO(days: number, hour = 10): string {
  const base = saoPauloTodayUtc();
  base.setUTCDate(base.getUTCDate() + days);
  // Seed times are expressed in America/Sao_Paulo (UTC-3 year-round currently).
  base.setUTCHours(hour + 3, 0, 0, 0);
  return base.toISOString();
}
function dateOnlyOffset(days: number): string {
  const base = saoPauloTodayUtc();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}
function monthOffset(monthsAgo: number): { ym: string; date: (day: number) => string } {
  const base = saoPauloTodayUtc();
  const dt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - monthsAgo, 1));
  const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
  return { ym, date: (day: number) => `${ym}-${String(day).padStart(2, '0')}` };
}

function buildDefaultSubscriptionPlans(): SubscriptionPlan[] {
  return [
    {
      id: 1,
      slug: 'basico',
      name: 'Básico',
      description: 'Ideal para pequenas fábricas iniciando o controle de ativos e ordens de serviço.',
      monthlyPrice: 390,
      maxUsers: 8,
      maxEquipment: 30,
      enabledModules: [
        'dashboard',
        'ativos',
        'solicitacoes',
        'ordens_servico',
        'preventivas',
        'equipe',
        'notificacoes',
        'administracao',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 2,
      slug: 'profissional',
      name: 'Profissional',
      description: 'Gestão completa com estoque, compras, indicadores MTBF/MTTR e notificações.',
      monthlyPrice: 890,
      maxUsers: 25,
      maxEquipment: 120,
      enabledModules: [
        'dashboard',
        'ativos',
        'solicitacoes',
        'ordens_servico',
        'preventivas',
        'estoque',
        'compras',
        'equipe',
        'indicadores',
        'notificacoes',
        'administracao',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 3,
      slug: 'enterprise',
      name: 'Enterprise',
      description: 'Operação industrial completa com TPM, 5 Porquês, usuários e ativos ampliados.',
      monthlyPrice: 1790,
      maxUsers: 100,
      maxEquipment: 500,
      enabledModules: [
        'dashboard',
        'ativos',
        'solicitacoes',
        'ordens_servico',
        'preventivas',
        'estoque',
        'compras',
        'equipe',
        'indicadores',
        'tpm',
        'notificacoes',
        'administracao',
      ],
      active: true,
      deletedAt: null,
    },
  ];
}

function buildDefaultEquipmentTypes(companyId: number, startId = 1): EquipmentType[] {
  const createdAt = daysOffsetISO(-180);
  const templates: Array<Omit<EquipmentType, 'id' | 'companyId' | 'createdAt' | 'deletedAt'>> = [
    {
      name: 'Compressor',
      description: 'Compressores de parafuso e pistão para rede de ar comprimido.',
      icon: 'wind',
      color: '#0284C7',
      customFields: [
        { key: 'potencia_hp', label: 'Potência', unit: 'HP', type: 'number', required: true },
        { key: 'pressao_bar', label: 'Pressão de Trabalho', unit: 'bar', type: 'number', required: true },
        { key: 'vazao_pcm', label: 'Vazão', unit: 'PCM', type: 'number' },
        { key: 'tensao_v', label: 'Tensão', unit: 'V', type: 'select', options: ['220V', '380V', '440V'] },
      ],
      defaultPlans: [
        {
          id: 'cmp-sem',
          title: 'Inspeção Semanal de Drenagem e Temperatura',
          routeType: 'inspecao',
          frequencyKind: 'semanal',
          intervalValue: 7,
          estimatedHours: 1,
          tasks: [
            'Verificar funcionamento do purgador eletrônico e drenar condensado',
            'Inspecionar nível de óleo e temperatura do bloco compressor',
            'Checar ruídos anormais e diferencial de pressão do filtro de ar',
          ],
          plannedParts: [],
        },
        {
          id: 'cmp-men',
          title: 'Preventiva Mensal de Filtros e Correias',
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          intervalValue: 30,
          estimatedHours: 2.5,
          tasks: [
            'Limpar ou substituir elemento filtrante de ar',
            'Inspecionar estado e tensionamento das correias',
            'Limpar radiador de óleo e verificar válvula termostática',
          ],
          plannedParts: [
            { partId: null, partCode: 'FLT-CMP', description: 'Filtro de ar do compressor', quantity: 1 },
          ],
        },
      ],
    },
    {
      name: 'Prensa',
      description: 'Prensas hidráulicas de braço giratório, ponte móvel e balancins.',
      icon: 'hammer',
      color: '#DC2626',
      customFields: [
        { key: 'capacidade_ton', label: 'Capacidade', unit: 'Ton', type: 'number', required: true },
        { key: 'pressao_hidraulica', label: 'Pressão Hidráulica', unit: 'bar', type: 'number' },
        { key: 'potencia_kw', label: 'Potência', unit: 'kW', type: 'number' },
        { key: 'tensao_v', label: 'Tensão', unit: 'V', type: 'select', options: ['220V', '380V', '440V'] },
      ],
      defaultPlans: [
        {
          id: 'prn-men',
          title: 'Preventiva Mensal Hidráulica e NR-12',
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          intervalValue: 30,
          estimatedHours: 3,
          tasks: [
            'Verificar nível e aspecto do óleo hidráulico ISO VG 68',
            'Testar cortina de luz e comando bimanual NR-12',
            'Inspecionar mangueiras e conexões quanto a vazamentos',
          ],
          plannedParts: [
            { partId: null, partCode: 'OLE-VG68', description: 'Óleo hidráulico ISO VG 68 (L)', quantity: 5 },
          ],
        },
      ],
    },
    {
      name: 'Máquina de Costura',
      description: 'Máquinas de coluna, reta eletrônica, pesponto e chanfradeiras.',
      icon: 'scissors',
      color: '#7C3AED',
      customFields: [
        { key: 'velocidade_ppm', label: 'Velocidade Máxima', unit: 'ppm', type: 'number' },
        { key: 'tensao_v', label: 'Tensão', unit: 'V', type: 'select', options: ['110V', '220V'] },
        { key: 'tipo_motor', label: 'Tipo de Motor', type: 'select', options: ['Direct-Drive', 'Servo', 'Convencional'] },
      ],
      defaultPlans: [
        {
          id: 'cos-qui',
          title: 'Lubrificação e Ajuste de Lançadeira',
          routeType: 'lubrificacao',
          frequencyKind: 'quinzenal',
          intervalValue: 15,
          estimatedHours: 1,
          tasks: [
            'Limpar cárter e repor óleo fino branco na bomba',
            'Conferir sincronismo agulha x lançadeira',
            'Inspecionar correia e pedaleira eletrônica',
          ],
          plannedParts: [],
        },
      ],
    },
    {
      name: 'Esteira',
      description: 'Esteiras transportadoras de montagem, alimentação e secagem.',
      icon: 'conveyor',
      color: '#D97706',
      customFields: [
        { key: 'comprimento_m', label: 'Comprimento', unit: 'm', type: 'number', required: true },
        { key: 'largura_mm', label: 'Largura da Lona', unit: 'mm', type: 'number' },
        { key: 'potencia_cv', label: 'Potência do Motoredutor', unit: 'CV', type: 'number' },
        { key: 'velocidade_max', label: 'Velocidade Máxima', unit: 'm/min', type: 'number' },
      ],
      defaultPlans: [
        {
          id: 'est-sem',
          title: 'Inspeção Semanal de Alinhamento e Segurança',
          routeType: 'inspecao',
          frequencyKind: 'semanal',
          intervalValue: 7,
          estimatedHours: 1.5,
          tasks: [
            'Verificar alinhamento e tensionamento da correia',
            'Checar temperatura de rolamentos e motoredutor',
            'Testar botoeiras de emergência ao longo da linha',
          ],
          plannedParts: [],
        },
      ],
    },
    {
      name: 'Motor Elétrico',
      description: 'Motores trifásicos, servomotores e motoredutores industriais.',
      icon: 'zap',
      color: '#059669',
      customFields: [
        { key: 'potencia_cv', label: 'Potência', unit: 'CV', type: 'number', required: true },
        { key: 'tensao_v', label: 'Tensão', unit: 'V', type: 'select', options: ['220V', '380V', '440V'] },
        { key: 'rotacao_rpm', label: 'Rotação', unit: 'RPM', type: 'number' },
        { key: 'carcaca', label: 'Carcaça', type: 'text' },
      ],
      defaultPlans: [
        {
          id: 'mot-tri',
          title: 'Termografia e Megômetro Trimestral',
          routeType: 'inspecao',
          frequencyKind: 'trimestral',
          intervalValue: 90,
          estimatedHours: 1.5,
          tasks: [
            'Medir corrente das três fases e equilíbrio',
            'Executar termografia nos bornes e mancais',
            'Verificar limpeza das aletas de refrigeração',
          ],
          plannedParts: [],
        },
      ],
    },
    {
      name: 'Ar-Condicionado',
      description: 'Equipamentos HVAC, splits industriais e chillers.',
      icon: 'snowflake',
      color: '#0891B2',
      customFields: [
        { key: 'capacidade_btu', label: 'Capacidade', unit: 'BTU/h', type: 'number', required: true },
        { key: 'gas_refrigerante', label: 'Gás Refrigerante', type: 'select', options: ['R-410A', 'R-32', 'R-22', 'R-134a'] },
        { key: 'tensao_v', label: 'Tensão', unit: 'V', type: 'select', options: ['220V', '380V'] },
      ],
      defaultPlans: [
        {
          id: 'hvac-men',
          title: 'PMOC Mensal — Limpeza de Filtros e Dreno',
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          intervalValue: 30,
          estimatedHours: 1,
          tasks: [
            'Higienizar filtros de ar e bandeja de condensado',
            'Medir temperatura de insuflamento e retorno',
            'Verificar corrente do compressor e condensadora',
          ],
          plannedParts: [],
        },
      ],
    },
    {
      name: 'Gerador',
      description: 'Grupos geradores diesel de emergência e energia contínua.',
      icon: 'battery',
      color: '#4F46E5',
      customFields: [
        { key: 'potencia_kva', label: 'Potência', unit: 'kVA', type: 'number', required: true },
        { key: 'combustivel', label: 'Combustível', type: 'select', options: ['Diesel', 'Gás Natural', 'Biocombustível'] },
        { key: 'capacidade_tanque', label: 'Tanque', unit: 'L', type: 'number' },
      ],
      defaultPlans: [
        {
          id: 'ger-men',
          title: 'Teste Mensal sob Carga e Baterias',
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          intervalValue: 30,
          estimatedHours: 2,
          tasks: [
            'Testar partida automática e operação por 30 minutos',
            'Medir tensão e eletrólito do banco de baterias',
            'Verificar nível de combustível, óleo e líquido de arrefecimento',
          ],
          plannedParts: [],
        },
      ],
    },
    {
      name: 'Empilhadeira',
      description: 'Empilhadeiras elétricas, GLP e transpaleteiras.',
      icon: 'truck',
      color: '#EA580C',
      customFields: [
        { key: 'capacidade_kg', label: 'Capacidade de Carga', unit: 'kg', type: 'number', required: true },
        { key: 'elevacao_m', label: 'Altura de Elevação', unit: 'm', type: 'number' },
        { key: 'propulsao', label: 'Propulsão', type: 'select', options: ['Elétrica', 'GLP', 'Diesel'] },
      ],
      defaultPlans: [
        {
          id: 'emp-men',
          title: 'Preventiva Mensal de Freios, Garfos e Hidráulica',
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          intervalValue: 30,
          estimatedHours: 2,
          tasks: [
            'Inspecionar trincas nos garfos e corrente de elevação',
            'Testar freios, buzina, giroflex e alarme de ré',
            'Verificar desgaste de pneus maciços e vazamentos hidráulicos',
          ],
          plannedParts: [],
        },
      ],
    },
  ];

  return templates.map((t, idx) => ({
    ...t,
    id: startId + idx,
    companyId,
    createdAt,
    deletedAt: null,
  }));
}

export function buildSeedDatabase(): DatabaseState {
  const profiles = buildDefaultProfiles();
  const subscriptionPlans = buildDefaultSubscriptionPlans();

  const platformSettings: PlatformSettings = {
    overdueDaysToBlock: 5,
    trialEndingAlertDays: 5,
    invoiceDueAlertDays: 5,
  };

  const companies: Company[] = [
    {
      id: 1,
      razaoSocial: 'Calçados Brasil Industrial Ltda.',
      name: 'Calçados Brasil',
      cnpj: '12.345.678/0001-90',
      address: 'Av. dos Industriais, 1450',
      city: 'Franca',
      state: 'SP',
      phone: '(16) 3721-9000',
      email: 'contato@calcadosbrasil.com.br',
      responsibleName: 'Carlos Eduardo Mendes',
      logoUrl: '',
      primaryColor: '#2563EB',
      status: 'ativa',
      planId: 3,
      planName: 'Enterprise',
      monthlyValue: 1790,
      billingDueDay: 10,
      trialDays: 0,
      trialEndsAt: null,
      subscriptionStartedAt: dateOnlyOffset(-360),
      subscriptionExpiresAt: dateOnlyOffset(24),
      paymentStatus: 'em_dia',
      plannedAlertDays: [7, 1, 0],
      preventiveMergeWindowDays: 7,
      retentionDays: 90,
      onboardingCompleted: true,
      learningEnabled: false,
      accessCode: 'CALCBRASIL',
      operatorBlocks: { proximos7dias: true, recado: true, metaSemana: true },
      operatorNotice: 'Prioridade da semana: preventivas das máquinas críticas.',
      operatorWeeklyGoal: 12,
      onboardingStep: 5,
      active: true,
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 2,
      razaoSocial: 'CouroSul Componentes e Solados Ltda.',
      name: 'CouroSul Componentes',
      cnpj: '98.765.432/0001-10',
      address: 'Rod. RS-239, Km 18, Pavilhão 4',
      city: 'Novo Hamburgo',
      state: 'RS',
      phone: '(51) 3581-4420',
      email: 'contato@courosul.com.br',
      responsibleName: 'Roberto Campos',
      logoUrl: '',
      primaryColor: '#0F766E',
      status: 'em_teste',
      planId: 2,
      planName: 'Profissional',
      monthlyValue: 890,
      billingDueDay: 15,
      trialDays: 14,
      trialEndsAt: dateOnlyOffset(4), // termina em 4 dias -> alerta pro dono!
      subscriptionStartedAt: dateOnlyOffset(-10),
      subscriptionExpiresAt: dateOnlyOffset(4),
      paymentStatus: 'pendente',
      plannedAlertDays: [7, 1, 0],
      preventiveMergeWindowDays: 7,
      retentionDays: 90,
      onboardingCompleted: true,
      learningEnabled: false,
      accessCode: 'COUROSUL',
      operatorBlocks: {},
      onboardingStep: 5,
      active: true,
      createdAt: daysOffsetISO(-10), // novo cliente no mês!
      deletedAt: null,
    },
    {
      id: 3,
      razaoSocial: 'MetalNova Estamparia Industrial S.A.',
      name: 'MetalNova Estamparia',
      cnpj: '44.556.789/0001-55',
      address: 'Rua Dona Francisca, 4200 — Distrito Industrial',
      city: 'Joinville',
      state: 'SC',
      phone: '(47) 3425-7710',
      email: 'financeiro@metalnova.com.br',
      responsibleName: 'Patrícia Vasconcelos',
      logoUrl: '',
      primaryColor: '#B45309',
      status: 'ativa', // syncInvoicesAndOverdueStatus bloqueará automaticamente como inadimplente!
      planId: 1,
      planName: 'Básico',
      monthlyValue: 390,
      billingDueDay: 5,
      trialDays: 0,
      trialEndsAt: null,
      subscriptionStartedAt: dateOnlyOffset(-120),
      subscriptionExpiresAt: dateOnlyOffset(-12),
      paymentStatus: 'atrasado',
      plannedAlertDays: [7, 1, 0],
      preventiveMergeWindowDays: 7,
      retentionDays: 90,
      onboardingCompleted: true,
      learningEnabled: false,
      accessCode: 'METALNOVA',
      operatorBlocks: {},
      onboardingStep: 5,
      active: true,
      createdAt: daysOffsetISO(-120),
      deletedAt: null,
    },
  ];

  const equipmentTypes: EquipmentType[] = [
    ...buildDefaultEquipmentTypes(1, 1),
    ...buildDefaultEquipmentTypes(2, 101).slice(0, 4), // Compressor, Prensa, Máquina de Costura, Esteira para CouroSul
    ...buildDefaultEquipmentTypes(3, 201).slice(0, 2), // Compressor, Prensa para MetalNova
  ];

  const users: User[] = [
    // Dono do Sistema (Ambiente 1 — companyId: 0)
    {
      id: 99,
      companyId: 0,
      profileId: 8,
      isSuperAdmin: true,
      name: 'Ricardo Almeida',
      email: 'dono@disponzo.com.br',
      passwordHash: '',
      department: 'Diretoria Disponzo SaaS',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-400),
      deletedAt: null,
    },
    // Empresa 1 — Calçados Brasil (Ativa / Em dia)
    {
      id: 1,
      companyId: 1,
      profileId: 1,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Carlos Eduardo Mendes',
      email: 'admin@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'Diretoria Industrial',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-180),
      deletedAt: null,
    },
    {
      id: 2,
      companyId: 1,
      profileId: 2,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Fernanda Albuquerque',
      email: 'gestor@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'Gestão de Manutenção',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-180),
      deletedAt: null,
    },
    {
      id: 3,
      companyId: 1,
      profileId: 3,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Rodrigo Vasconcelos',
      email: 'pcm@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'PCM / Engenharia',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-175),
      deletedAt: null,
    },
    {
      id: 4,
      companyId: 1,
      profileId: 4,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Marcos Vinícius Souza',
      email: 'supervisor@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'Supervisão de Manutenção',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-170),
      deletedAt: null,
    },
    {
      id: 5,
      companyId: 1,
      profileId: 5,
      isSuperAdmin: false,
      isDemo: true,
      name: 'João Paulo Ferreira',
      email: 'tecnico@calcadosbrasil.com.br',
      username: 'joao.ferreira',
      pinHash: hashPassword('4826'),
      passwordHash: '',
      department: 'Manutenção Mecânica',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-160),
      deletedAt: null,
    },
    {
      id: 6,
      companyId: 1,
      profileId: 6,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Juliana Costa Lima',
      email: 'operador@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'Produção - Costura',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-150),
      deletedAt: null,
    },
    {
      id: 7,
      companyId: 1,
      profileId: 7,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Antônio Ribeiro Silva',
      email: 'almoxarife@calcadosbrasil.com.br',
      passwordHash: '',
      department: 'Almoxarifado Técnico',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-145),
      deletedAt: null,
    },
    // Empresa 2 — CouroSul Componentes (Em Teste)
    {
      id: 8,
      companyId: 2,
      profileId: 1,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Roberto Campos',
      email: 'admin@courosul.com.br',
      passwordHash: '',
      department: 'Diretoria CouroSul',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-10),
      deletedAt: null,
    },
    {
      id: 9,
      companyId: 2,
      profileId: 5,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Lucas Menezes',
      email: 'tecnico@courosul.com.br',
      passwordHash: '',
      department: 'Manutenção CouroSul',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-9),
      deletedAt: null,
    },
    // Empresa 3 — MetalNova Estamparia (Inadimplente)
    {
      id: 10,
      companyId: 3,
      profileId: 1,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Patrícia Vasconcelos',
      email: 'admin@metalnova.com.br',
      passwordHash: '',
      department: 'Diretoria MetalNova',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-120),
      deletedAt: null,
    },
    {
      id: 11,
      companyId: 3,
      profileId: 5,
      isSuperAdmin: false,
      isDemo: true,
      name: 'Diego Martins',
      email: 'tecnico@metalnova.com.br',
      passwordHash: '',
      department: 'Estamparia MetalNova',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: daysOffsetISO(-110),
      deletedAt: null,
    },
  ];

  const areas: Area[] = [
    { id: 1, code: 'CORTE', name: 'Corte', description: 'Setor de corte de couro, sintéticos e palmilhas', deletedAt: null },
    { id: 2, code: 'COSTURA', name: 'Costura', description: 'Linhas de pesponto, chanfração e costura estrutural', deletedAt: null },
    { id: 3, code: 'MONTAGEM', name: 'Montagem', description: 'Esteiras de montagem, injeção de solado, secagem e acabamento', deletedAt: null },
  ];

  const costCenters: CostCenter[] = [
    { id: 1, code: 'CC-101', name: 'CC Corte Hidráulico', areaId: 1, monthlyBudget: 18500, deletedAt: null },
    { id: 2, code: 'CC-201', name: 'CC Pesponto e Costura', areaId: 2, monthlyBudget: 14200, deletedAt: null },
    { id: 3, code: 'CC-301', name: 'CC Montagem e Solado', areaId: 3, monthlyBudget: 26000, deletedAt: null },
    { id: 4, code: 'CC-901', name: 'CC Utilidades e Ar Comprimido', areaId: 3, monthlyBudget: 12000, deletedAt: null },
  ];

  const specialties: Specialty[] = [
    { id: 1, code: 'MEC', name: 'Mecânica Industrial', deletedAt: null },
    { id: 2, code: 'ELE', name: 'Elétrica Industrial', deletedAt: null },
    { id: 3, code: 'INS', name: 'Instrumentação e Automação', deletedAt: null },
  ];

  const failureTypes: FailureType[] = [
    { id: 1, code: 'FAL-MEC', name: 'Desgaste / Fadiga Mecânica', category: 'Mecânica', deletedAt: null },
    { id: 2, code: 'FAL-HID', name: 'Vazamento / Perda de Pressão Hidráulica', category: 'Hidráulica', deletedAt: null },
    { id: 3, code: 'FAL-ELE', name: 'Curto / Sobrecarga / Falha Elétrica', category: 'Elétrica', deletedAt: null },
    { id: 4, code: 'FAL-PNE', name: 'Falha Pneumática / Válvula Solenoide', category: 'Pneumática', deletedAt: null },
    { id: 5, code: 'FAL-SEN', name: 'Falha de Sensor / CLP / Automação', category: 'Instrumentação', deletedAt: null },
    { id: 6, code: 'FAL-LUB', name: 'Falta ou Contaminação de Lubrificação', category: 'Lubrificação', deletedAt: null },
  ];

  const failureCauses: FailureCause[] = [
    { id: 1, code: 'CAU-01', name: 'Desgaste natural de componente por fim de vida útil', deletedAt: null },
    { id: 2, code: 'CAU-02', name: 'Lubrificação insuficiente ou óleo contaminado', deletedAt: null },
    { id: 3, code: 'CAU-03', name: 'Desalinhamento ou folga mecânica excessiva', deletedAt: null },
    { id: 4, code: 'CAU-04', name: 'Oscilação de tensão ou aquecimento de painel', deletedAt: null },
    { id: 5, code: 'CAU-05', name: 'Erro operacional ou setup fora de especificação', deletedAt: null },
    { id: 6, code: 'CAU-06', name: 'Acúmulo de poeira de couro / resíduos no mecanismo', deletedAt: null },
  ];

  // Hierarquia: Planta (100) -> Áreas (101-103) -> Linhas (104-106) -> 15 Equipamentos (1-15) -> Componentes (201-203)
  const rawMachines: Array<Omit<Asset, 'qrCodePayload' | 'createdAt' | 'deletedAt'>> = [
    {
      id: 1,
      parentId: 104,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COR-PRN-01',
      name: 'Prensa Hidráulica de Braço Giratório 25T',
      manufacturer: 'Atom',
      model: 'SE-25C',
      serialNumber: 'ATM-2021-8841',
      year: 2021,
      location: 'Galpão A · Setor Corte · Baia 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 8420,
      acquisitionValue: 118000,
    },
    {
      id: 2,
      parentId: 104,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COR-PRN-02',
      name: 'Prensa Hidráulica de Ponte Móvel 40T',
      manufacturer: 'Comelz',
      model: 'TP-400',
      serialNumber: 'CMZ-2020-3320',
      year: 2020,
      location: 'Galpão A · Setor Corte · Baia 02',
      criticality: 'A',
      status: 'parado',
      operatingHours: 9150,
      acquisitionValue: 165000,
    },
    {
      id: 3,
      parentId: 104,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COR-BAL-03',
      name: 'Balancim Hidráulico Automático de Corte',
      manufacturer: 'Frezza & Cia',
      model: 'BH-3000',
      serialNumber: 'FRZ-2019-1190',
      year: 2019,
      location: 'Galpão A · Setor Corte · Baia 03',
      criticality: 'A',
      status: 'operando',
      operatingHours: 10420,
      acquisitionValue: 142000,
    },
    {
      id: 4,
      parentId: 104,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 3,
      hierarchyLevel: 'maquina',
      tag: 'COR-CNC-04',
      name: 'Mesa de Corte CNC Oscilante Dupla Cabeça',
      manufacturer: 'Teseo',
      model: 'LC-2200',
      serialNumber: 'TSO-2023-0541',
      year: 2023,
      location: 'Galpão A · Setor Corte · Baia 04',
      criticality: 'A',
      status: 'operando',
      operatingHours: 5120,
      acquisitionValue: 295000,
    },
    {
      id: 5,
      parentId: 105,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COS-MAQ-01',
      name: 'Máquina de Costura Coluna Dupla Transporte',
      manufacturer: 'Pfaff',
      model: '591-900',
      serialNumber: 'PFF-2021-4410',
      year: 2021,
      location: 'Galpão B · Linha Costura 01 · Posto 04',
      criticality: 'B',
      status: 'operando',
      operatingHours: 7340,
      acquisitionValue: 28500,
    },
    {
      id: 6,
      parentId: 105,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COS-MAQ-02',
      name: 'Máquina de Costura Reta Eletrônica Direct-Drive',
      manufacturer: 'Juki',
      model: 'DDL-9000C',
      serialNumber: 'JKI-2022-7723',
      year: 2022,
      location: 'Galpão B · Linha Costura 01 · Posto 08',
      criticality: 'B',
      status: 'em_manutencao',
      operatingHours: 6180,
      acquisitionValue: 19400,
    },
    {
      id: 7,
      parentId: 105,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COS-MAQ-03',
      name: 'Máquina de Costura Programada CNC Cabedal',
      manufacturer: 'Jack',
      model: 'JK-T3020G',
      serialNumber: 'JCK-2023-1988',
      year: 2023,
      location: 'Galpão B · Linha Costura 02 · Posto 02',
      criticality: 'A',
      status: 'operando',
      operatingHours: 4890,
      acquisitionValue: 64000,
    },
    {
      id: 8,
      parentId: 105,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COS-CHF-04',
      name: 'Chanfradeira de Couro de Precisão',
      manufacturer: 'Fortuna',
      model: 'V50-Super',
      serialNumber: 'FRT-2020-6632',
      year: 2020,
      location: 'Galpão B · Linha Costura 01 · Preparação',
      criticality: 'B',
      status: 'operando',
      operatingHours: 7850,
      acquisitionValue: 32000,
    },
    {
      id: 9,
      parentId: 105,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'COS-EST-05',
      name: 'Esteira Alimentadora de Pesponto 18m',
      manufacturer: 'Mastermac',
      model: 'EM-1800',
      serialNumber: 'MST-2019-2140',
      year: 2019,
      location: 'Galpão B · Corredor Central Costura',
      criticality: 'A',
      status: 'operando',
      operatingHours: 11200,
      acquisitionValue: 74000,
    },
    {
      id: 10,
      parentId: 106,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'MON-EST-01',
      name: 'Esteira Principal de Montagem e Calçado 32m',
      manufacturer: 'Brembana',
      model: 'MNT-320',
      serialNumber: 'BRM-2020-5501',
      year: 2020,
      location: 'Galpão C · Linha Montagem 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 9840,
      acquisitionValue: 195000,
    },
    {
      id: 11,
      parentId: 106,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 3,
      hierarchyLevel: 'maquina',
      tag: 'MON-INJ-02',
      name: 'Injetora Rotativa de Solado PU/TR 16 Estações',
      manufacturer: 'Main Group',
      model: 'MG-16R',
      serialNumber: 'MGP-2021-9021',
      year: 2021,
      location: 'Galpão C · Célula Solado',
      criticality: 'A',
      status: 'parado',
      operatingHours: 8960,
      acquisitionValue: 480000,
    },
    {
      id: 12,
      parentId: 106,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'MON-CON-03',
      name: 'Máquina Conformadora de Bico e Traseiro',
      manufacturer: 'Cerim',
      model: 'K-78',
      serialNumber: 'CRM-2022-3310',
      year: 2022,
      location: 'Galpão C · Linha Montagem 01 · Posto 02',
      criticality: 'B',
      status: 'operando',
      operatingHours: 6420,
      acquisitionValue: 92000,
    },
    {
      id: 13,
      parentId: 106,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 4,
      hierarchyLevel: 'maquina',
      tag: 'MON-TUN-04',
      name: 'Túnel de Reativação e Secagem UV 6 Zonas',
      manufacturer: 'Orisol',
      model: 'UV-6000',
      serialNumber: 'ORS-2021-7112',
      year: 2021,
      location: 'Galpão C · Linha Montagem 01 · Posto 09',
      criticality: 'B',
      status: 'operando',
      operatingHours: 7980,
      acquisitionValue: 88000,
    },
    {
      id: 14,
      parentId: 106,
      areaId: 3,
      costCenterId: 4,
      responsibleId: 2,
      hierarchyLevel: 'maquina',
      tag: 'UTI-CMP-01',
      name: 'Compressor de Parafuso 40HP c/ Inversor',
      manufacturer: 'Atlas Copco',
      model: 'GA-30 VSD+',
      serialNumber: 'ATC-2020-8812',
      year: 2020,
      location: 'Casa de Máquinas · Utilidades',
      criticality: 'A',
      status: 'operando',
      operatingHours: 14200,
      acquisitionValue: 135000,
    },
    {
      id: 15,
      parentId: 106,
      areaId: 3,
      costCenterId: 4,
      responsibleId: 2,
      hierarchyLevel: 'maquina',
      tag: 'UTI-CMP-02',
      name: 'Compressor de Parafuso Reserva 30HP',
      manufacturer: 'Schulz',
      model: 'SRP-4030',
      serialNumber: 'SCH-2018-4105',
      year: 2018,
      location: 'Casa de Máquinas · Utilidades',
      criticality: 'B',
      status: 'operando',
      operatingHours: 11850,
      acquisitionValue: 86000,
    },
  ];

  const structuralNodes: Asset[] = [
    {
      id: 100,
      parentId: null,
      areaId: null,
      costCenterId: null,
      responsibleId: 1,
      hierarchyLevel: 'planta',
      tag: 'PLT-FRANCA-01',
      name: 'Unidade Fabril Franca — Calçados Brasil',
      manufacturer: 'Planta Industrial',
      model: 'Unidade I',
      serialNumber: 'PLT-01',
      year: 2015,
      location: 'Distrito Industrial · Franca/SP',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/PLT-FRANCA-01',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 101,
      parentId: 100,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'area',
      tag: 'AREA-CORTE',
      name: 'Área de Corte',
      manufacturer: 'Setor Produtivo',
      model: 'Galpão A',
      serialNumber: 'AREA-01',
      year: 2015,
      location: 'Galpão A',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/AREA-CORTE',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 102,
      parentId: 100,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'area',
      tag: 'AREA-COSTURA',
      name: 'Área de Costura',
      manufacturer: 'Setor Produtivo',
      model: 'Galpão B',
      serialNumber: 'AREA-02',
      year: 2015,
      location: 'Galpão B',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/AREA-COSTURA',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 103,
      parentId: 100,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 4,
      hierarchyLevel: 'area',
      tag: 'AREA-MONTAGEM',
      name: 'Área de Montagem e Utilidades',
      manufacturer: 'Setor Produtivo',
      model: 'Galpão C',
      serialNumber: 'AREA-03',
      year: 2015,
      location: 'Galpão C',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/AREA-MONTAGEM',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 104,
      parentId: 101,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'linha',
      tag: 'LIN-CORTE-01',
      name: 'Linha de Corte Principal',
      manufacturer: 'Linha',
      model: 'LC-01',
      serialNumber: 'LIN-01',
      year: 2018,
      location: 'Galpão A · Linha 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/LIN-CORTE-01',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 105,
      parentId: 102,
      areaId: 2,
      costCenterId: 2,
      responsibleId: 4,
      hierarchyLevel: 'linha',
      tag: 'LIN-COST-01',
      name: 'Linha de Pesponto e Costura',
      manufacturer: 'Linha',
      model: 'LP-01',
      serialNumber: 'LIN-02',
      year: 2018,
      location: 'Galpão B · Linha 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/LIN-COST-01',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
    {
      id: 106,
      parentId: 103,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 4,
      hierarchyLevel: 'linha',
      tag: 'LIN-MONT-01',
      name: 'Linha de Montagem e Utilidades',
      manufacturer: 'Linha',
      model: 'LM-01',
      serialNumber: 'LIN-03',
      year: 2018,
      location: 'Galpão C · Linha 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/LIN-MONT-01',
      createdAt: daysOffsetISO(-360),
      deletedAt: null,
    },
  ];

  const componentNodes: Asset[] = [
    {
      id: 201,
      parentId: 2,
      areaId: 1,
      costCenterId: 1,
      responsibleId: 4,
      hierarchyLevel: 'componente',
      tag: 'COR-PRN-02-UH',
      name: 'Unidade Hidráulica Principal 15HP',
      manufacturer: 'Bosch Rexroth',
      model: 'A10VSO',
      serialNumber: 'BRX-2020-912',
      year: 2020,
      location: 'COR-PRN-02 · Base',
      criticality: 'A',
      status: 'parado',
      operatingHours: 9150,
      acquisitionValue: 24000,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/COR-PRN-02-UH',
      createdAt: daysOffsetISO(-250),
      deletedAt: null,
    },
    {
      id: 202,
      parentId: 11,
      areaId: 3,
      costCenterId: 3,
      responsibleId: 3,
      hierarchyLevel: 'componente',
      tag: 'MON-INJ-02-CLP',
      name: 'Painel CLP e Inversores de Injeção',
      manufacturer: 'Siemens',
      model: 'S7-1200',
      serialNumber: 'SIE-2021-409',
      year: 2021,
      location: 'MON-INJ-02 · Lateral',
      criticality: 'A',
      status: 'parado',
      operatingHours: 8960,
      acquisitionValue: 31000,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/MON-INJ-02-CLP',
      createdAt: daysOffsetISO(-250),
      deletedAt: null,
    },
    {
      id: 203,
      parentId: 14,
      areaId: 3,
      costCenterId: 4,
      responsibleId: 2,
      hierarchyLevel: 'componente',
      tag: 'UTI-CMP-01-ELM',
      name: 'Elemento Compressor e Separador de Óleo',
      manufacturer: 'Atlas Copco',
      model: 'VSD-30',
      serialNumber: 'ATC-EL-882',
      year: 2020,
      location: 'UTI-CMP-01 · Câmara',
      criticality: 'A',
      status: 'operando',
      operatingHours: 14200,
      acquisitionValue: 28000,
      qrCodePayload: 'disponzo://asset/CALCBRASIL/UTI-CMP-01-ELM',
      createdAt: daysOffsetISO(-250),
      deletedAt: null,
    },
  ];

  const machines: Asset[] = rawMachines.map((m) => ({
    ...m,
    qrCodePayload: `disponzo://asset/CALCBRASIL/${m.tag}`,
    createdAt: daysOffsetISO(-300),
    deletedAt: null,
  }));

  const assets: Asset[] = [...structuralNodes, ...machines, ...componentNodes];

  const assetDocuments: AssetDocument[] = [
    {
      id: 1,
      assetId: 1,
      title: 'Manual Técnico Atom SE-25C (Operação e Manutenção)',
      docType: 'manual',
      fileUrl: '#doc-atom-se25c',
      createdAt: daysOffsetISO(-200),
      deletedAt: null,
    },
    {
      id: 2,
      assetId: 2,
      title: 'Diagrama Hidráulico e Elétrico Comelz TP-400',
      docType: 'esquema_eletrico',
      fileUrl: '#doc-comelz-tp400',
      createdAt: daysOffsetISO(-190),
      deletedAt: null,
    },
    {
      id: 3,
      assetId: 11,
      title: 'Esquema de Aquecimento e Bicos Injetora MG-16R',
      docType: 'desenho',
      fileUrl: '#doc-maingroup-mg16r',
      createdAt: daysOffsetISO(-150),
      deletedAt: null,
    },
    {
      id: 4,
      assetId: 14,
      title: 'Certificado Vaso de Pressão NR-13 Atlas Copco GA-30',
      docType: 'certificado',
      fileUrl: '#doc-nr13-ga30',
      createdAt: daysOffsetISO(-90),
      deletedAt: null,
    },
  ];

  // 8 Técnicos
  const technicians: Technician[] = [
    {
      id: 1,
      userId: 5,
      specialtyId: 1,
      name: 'João Paulo Ferreira',
      registrationCode: 'TEC-001',
      shift: '1º Turno',
      hourlyCost: 68.5,
      skills: ['Hidráulica', 'Prensas Atom/Comelz', 'Solda TIG', 'Alinhamento'],
      active: true,
      deletedAt: null,
    },
    {
      id: 2,
      userId: null,
      specialtyId: 1,
      name: 'Rafael Augusto Nogueira',
      registrationCode: 'TEC-002',
      shift: '1º Turno',
      hourlyCost: 64.0,
      skills: ['Máquinas de Costura Pfaff/Juki', 'Pneumática', 'Rolamentos'],
      active: true,
      deletedAt: null,
    },
    {
      id: 3,
      userId: null,
      specialtyId: 2,
      name: 'Lucas Henrique Batista',
      registrationCode: 'TEC-003',
      shift: '1º Turno',
      hourlyCost: 74.0,
      skills: ['Comandos Elétricos', 'Inversores WEG', 'NR-10', 'Motores Trifásicos'],
      active: true,
      deletedAt: null,
    },
    {
      id: 4,
      userId: null,
      specialtyId: 3,
      name: 'Thiago Moreira Santos',
      registrationCode: 'TEC-004',
      shift: '1º Turno',
      hourlyCost: 82.0,
      skills: ['CLP Siemens/Delta', 'Sensores Indutivos', 'CNC Teseo', 'Servoacionamento'],
      active: true,
      deletedAt: null,
    },
    {
      id: 5,
      userId: null,
      specialtyId: 1,
      name: 'Eduardo Gomes da Cruz',
      registrationCode: 'TEC-005',
      shift: '2º Turno',
      hourlyCost: 66.0,
      skills: ['Esteiras Transportadoras', 'Redutores', 'Compressores', 'Lubrificação'],
      active: true,
      deletedAt: null,
    },
    {
      id: 6,
      userId: null,
      specialtyId: 2,
      name: 'Bruno César Oliveira',
      registrationCode: 'TEC-006',
      shift: '2º Turno',
      hourlyCost: 72.0,
      skills: ['Painéis Elétricos', 'Resistências Térmicas', 'Túnel UV', 'NR-10'],
      active: true,
      deletedAt: null,
    },
    {
      id: 7,
      userId: null,
      specialtyId: 1,
      name: 'Cláudio Roberto Teixeira',
      registrationCode: 'TEC-007',
      shift: '3º Turno',
      hourlyCost: 70.0,
      skills: ['Injetoras PU/TR', 'Válvulas Proporcionais', 'NR-35', 'Hidráulica'],
      active: true,
      deletedAt: null,
    },
    {
      id: 8,
      userId: null,
      specialtyId: 3,
      name: 'Patrícia Helena Duarte',
      registrationCode: 'TEC-008',
      shift: 'Administrativo',
      hourlyCost: 79.0,
      skills: ['Preditiva Termografia', 'Análise de Vibração', 'Calibração', 'NR-12'],
      active: true,
      deletedAt: null,
    },
  ];

  const technicianCertifications: TechnicianCertification[] = [
    { id: 1, technicianId: 1, name: 'NR-12 Segurança em Máquinas e Prensas', code: 'NR-12', issuedAt: dateOnlyOffset(-340), expiresAt: dateOnlyOffset(25), deletedAt: null },
    { id: 2, technicianId: 1, name: 'NR-35 Trabalho em Altura', code: 'NR-35', issuedAt: dateOnlyOffset(-680), expiresAt: dateOnlyOffset(12), deletedAt: null },
    { id: 3, technicianId: 2, name: 'NR-12 Segurança em Máquinas de Costura', code: 'NR-12', issuedAt: dateOnlyOffset(-180), expiresAt: dateOnlyOffset(185), deletedAt: null },
    { id: 4, technicianId: 3, name: 'NR-10 Segurança em Instalações Elétricas', code: 'NR-10', issuedAt: dateOnlyOffset(-710), expiresAt: dateOnlyOffset(18), deletedAt: null },
    { id: 5, technicianId: 3, name: 'NR-10 SEP Sistema Elétrico de Potência', code: 'NR-10 SEP', issuedAt: dateOnlyOffset(-200), expiresAt: dateOnlyOffset(530), deletedAt: null },
    { id: 6, technicianId: 4, name: 'NR-10 Básico e Automação Industrial', code: 'NR-10', issuedAt: dateOnlyOffset(-120), expiresAt: dateOnlyOffset(610), deletedAt: null },
    { id: 7, technicianId: 5, name: 'NR-35 Trabalho em Altura', code: 'NR-35', issuedAt: dateOnlyOffset(-400), expiresAt: dateOnlyOffset(330), deletedAt: null },
    { id: 8, technicianId: 6, name: 'NR-10 Reciclagem Bienal', code: 'NR-10', issuedAt: dateOnlyOffset(-740), expiresAt: dateOnlyOffset(-10), deletedAt: null },
    { id: 9, technicianId: 7, name: 'NR-13 Operação e Manutenção Compressores', code: 'NR-13', issuedAt: dateOnlyOffset(-150), expiresAt: dateOnlyOffset(215), deletedAt: null },
    { id: 10, technicianId: 8, name: 'Termografia Nível I — Calibração Infravermelha', code: 'CAL-TERM', issuedAt: dateOnlyOffset(-350), expiresAt: dateOnlyOffset(15), deletedAt: null },
  ];

  const onCallSchedules: OnCallSchedule[] = [
    { id: 1, technicianId: 1, startDate: dateOnlyOffset(-1), endDate: dateOnlyOffset(5), shift: 'Plantão Fim de Semana / Noturno', notes: 'Cobertura Prensas e Hidráulica', deletedAt: null },
    { id: 2, technicianId: 3, startDate: dateOnlyOffset(-1), endDate: dateOnlyOffset(5), shift: 'Plantão Fim de Semana / Noturno', notes: 'Cobertura Elétrica e Cabines', deletedAt: null },
    { id: 3, technicianId: 5, startDate: dateOnlyOffset(6), endDate: dateOnlyOffset(12), shift: 'Plantão Semana Seguinte', notes: 'Cobertura Esteiras e Compressores', deletedAt: null },
    { id: 4, technicianId: 6, startDate: dateOnlyOffset(6), endDate: dateOnlyOffset(12), shift: 'Plantão Semana Seguinte', notes: 'Cobertura Elétrica 2º/3º Turno', deletedAt: null },
  ];

  // 40 Peças em Estoque (algumas intencionalmente abaixo do mínimo para alertas e sugestão de compra)
  const rawParts: Array<[string, string, string, string, number, string, number, number, number, number, 'A' | 'B' | 'C', number]> = [
    ['PEC-001', 'Bomba Hidráulica de Pistões Axiais 18cc', 'UN', 'Bosch Rexroth', 4250.0, 'RUA-A-01', 1, 2, 4, 2, 'A', -5],
    ['PEC-002', 'Válvula Solenoide Hidráulica 4/3 Vias 24VDC', 'UN', 'Parker', 680.0, 'RUA-A-02', 2, 3, 8, 4, 'A', -3],
    ['PEC-003', 'Sensor Indutivo M12 PNP NA 4mm', 'UN', 'Sick', 195.0, 'RUA-B-01', 4, 6, 20, 8, 'B', -2],
    ['PEC-004', 'Inversor de Frequência 5CV 380V Trifásico', 'UN', 'WEG', 2180.0, 'RUA-B-02', 2, 2, 5, 2, 'A', -18],
    ['PEC-005', 'Contator Tripolar 25A Bobina 220V', 'UN', 'Schneider', 148.0, 'RUA-B-03', 8, 5, 20, 7, 'B', -7],
    ['PEC-006', 'Relé Térmico de Sobrecarga 17-25A', 'UN', 'Schneider', 162.0, 'RUA-B-04', 5, 4, 15, 6, 'B', -12],
    ['PEC-007', 'Rolamento Rígido de Esferas 6205-2RS', 'UN', 'SKF', 46.5, 'RUA-C-01', 14, 10, 40, 15, 'B', -1],
    ['PEC-008', 'Rolamento Rígido de Esferas 6308-2RS', 'UN', 'SKF', 94.0, 'RUA-C-02', 3, 6, 20, 8, 'B', -4],
    ['PEC-009', 'Correia Sincronizadora HTD 8M 1120', 'UN', 'Gates', 215.0, 'RUA-C-03', 4, 4, 12, 6, 'B', -9],
    ['PEC-010', 'Correia em V Perfil B-52', 'UN', 'Gates', 58.0, 'RUA-C-04', 10, 6, 24, 9, 'C', -14],
    ['PEC-011', 'Óleo Hidráulico Mineral ISO VG 68 (Balde 20L)', 'BD', 'Mobil', 490.0, 'RUA-D-01', 5, 4, 12, 6, 'A', -6],
    ['PEC-012', 'Óleo Sintético para Compressor Rotor 20L', 'BD', 'Atlas Copco', 1390.0, 'RUA-D-02', 2, 2, 6, 3, 'A', -25],
    ['PEC-013', 'Filtro Separador de Óleo Compressor GA-30', 'UN', 'Atlas Copco', 890.0, 'RUA-D-03', 1, 2, 4, 2, 'A', -30],
    ['PEC-014', 'Filtro de Retorno Hidráulico 10 Micra', 'UN', 'Hydac', 240.0, 'RUA-D-04', 6, 4, 12, 6, 'B', -11],
    ['PEC-015', 'Mangueira Hidráulica Alta Pressão 1/2" c/ Terminais', 'UN', 'Aeroquip', 185.0, 'RUA-A-05', 5, 4, 14, 6, 'B', -8],
    ['PEC-016', 'Kit Vedação Cilindro Hidráulico 80mm', 'KT', 'Parker', 310.0, 'RUA-A-06', 2, 3, 8, 4, 'B', -10],
    ['PEC-017', 'Lançadeira Rotativa Completa Coluna Pfaff 591', 'UN', 'Cerliani', 540.0, 'RUA-E-01', 3, 3, 8, 4, 'A', -4],
    ['PEC-018', 'Lançadeira Máquina Reta Juki DDL-9000', 'UN', 'Hirose', 320.0, 'RUA-E-02', 2, 3, 10, 4, 'B', -3],
    ['PEC-019', 'Motor Servo Direct-Drive 550W 220V Costura', 'UN', 'Jack', 780.0, 'RUA-E-03', 2, 2, 6, 3, 'A', -20],
    ['PEC-020', 'Correia Dentada Pequena Motor Costura 3M-270', 'UN', 'Bando', 32.0, 'RUA-E-04', 18, 10, 40, 15, 'C', -2],
    ['PEC-021', 'Lâmina Circular Chanfradeira 118x54mm', 'UN', 'Fortuna', 265.0, 'RUA-E-05', 6, 4, 16, 6, 'B', -15],
    ['PEC-022', 'Pedra Rebolo Afiadora Chanfradeira', 'UN', 'Fortuna', 110.0, 'RUA-E-06', 5, 3, 10, 4, 'C', -35],
    ['PEC-023', 'Lâmpada Infravermelho Quartzo 1500W Túnel UV', 'UN', 'Philips', 410.0, 'RUA-F-01', 3, 4, 12, 6, 'B', -5],
    ['PEC-024', 'Termopar Tipo J Cabo 2m Injetora Solado', 'UN', 'Novus', 135.0, 'RUA-F-02', 8, 5, 18, 7, 'B', -7],
    ['PEC-025', 'Resistência Coleira Mica 220V 1200W', 'UN', 'Watlow', 290.0, 'RUA-F-03', 4, 4, 12, 6, 'B', -16],
    ['PEC-026', 'Bico Injetor Aquecido PU/TR MG-16R', 'UN', 'Main Group', 1650.0, 'RUA-F-04', 1, 2, 4, 2, 'A', -19],
    ['PEC-027', 'Módulo I/O Digital 16 Entradas CLP S7-1200', 'UN', 'Siemens', 1420.0, 'RUA-B-05', 1, 1, 3, 2, 'A', -45],
    ['PEC-028', 'Fonte Chaveada 24VDC 10A Trilho DIN', 'UN', 'Mean Well', 285.0, 'RUA-B-06', 4, 3, 10, 4, 'B', -13],
    ['PEC-029', 'Disjuntor Motor 16-20A', 'UN', 'WEG', 175.0, 'RUA-B-07', 6, 4, 12, 5, 'B', -22],
    ['PEC-030', 'Botão de Emergência Cogumelo c/ Trava 2NF', 'UN', 'Schneider', 78.0, 'RUA-B-08', 9, 5, 20, 8, 'C', -28],
    ['PEC-031', 'Cortina de Luz Segurança NR-12 600mm', 'PAR', 'Schmersal', 2890.0, 'RUA-B-09', 1, 1, 3, 2, 'A', -60],
    ['PEC-032', 'Cilindro Pneumático ISO 15552 Ø50x100mm', 'UN', 'Festo', 430.0, 'RUA-G-01', 3, 2, 8, 4, 'B', -14],
    ['PEC-033', 'Válvula Pneumática 5/2 Vias Duplo Solenoide', 'UN', 'Festo', 345.0, 'RUA-G-02', 4, 3, 10, 5, 'B', -9],
    ['PEC-034', 'Tubo Poliuretano Azul 8mm (Rolo 25m)', 'RL', 'Festo', 95.0, 'RUA-G-03', 4, 2, 8, 3, 'C', -21],
    ['PEC-035', 'Conjunto Lubrifil Preparador de Ar 1/2"', 'UN', 'SMC', 390.0, 'RUA-G-04', 2, 2, 6, 3, 'B', -40],
    ['PEC-036', 'Roleta / Rolete Tensor Esteira Montagem Ø50x400', 'UN', 'Mastermac', 145.0, 'RUA-H-01', 12, 8, 30, 12, 'B', -6],
    ['PEC-037', 'Emenda Mecânica Inox para Correia Transportadora', 'CX', 'Flexco', 190.0, 'RUA-H-02', 4, 3, 10, 5, 'C', -32],
    ['PEC-038', 'Graxa Industrial Lítio EP-2 (Cartucho 400g)', 'UN', 'Texaco', 38.0, 'RUA-D-05', 22, 12, 48, 18, 'C', -1],
    ['PEC-039', 'Lâmina Oscilante Carbeto Tungstênio Mesa CNC', 'UN', 'Teseo', 315.0, 'RUA-A-07', 7, 6, 24, 10, 'A', -3],
    ['PEC-040', 'Manômetro Glicerina 0-250 Bar Rosca 1/4" BSP', 'UN', 'Wika', 112.0, 'RUA-A-08', 5, 4, 12, 6, 'C', -95],
  ];

  const parts: Part[] = rawParts.map((p, idx) => ({
    id: idx + 1,
    code: p[0],
    description: p[1],
    unit: p[2],
    manufacturer: p[3],
    unitCost: p[4],
    physicalLocation: p[5],
    balance: p[6],
    minStock: p[7],
    maxStock: p[8],
    reorderPoint: p[9],
    abcClass: p[10],
    lastMovementAt: daysOffsetISO(p[11]),
    deletedAt: null,
  }));

  const assetSpareParts: AssetSparePart[] = [
    { id: 1, assetId: 1, partId: 2, standardQty: 1 },
    { id: 2, assetId: 1, partId: 11, standardQty: 2 },
    { id: 3, assetId: 1, partId: 31, standardQty: 1 },
    { id: 4, assetId: 2, partId: 1, standardQty: 1 },
    { id: 5, assetId: 2, partId: 14, standardQty: 1 },
    { id: 6, assetId: 2, partId: 16, standardQty: 1 },
    { id: 7, assetId: 4, partId: 39, standardQty: 2 },
    { id: 8, assetId: 5, partId: 17, standardQty: 1 },
    { id: 9, assetId: 6, partId: 18, standardQty: 1 },
    { id: 10, assetId: 6, partId: 19, standardQty: 1 },
    { id: 11, assetId: 10, partId: 7, standardQty: 2 },
    { id: 12, assetId: 10, partId: 36, standardQty: 2 },
    { id: 13, assetId: 11, partId: 24, standardQty: 2 },
    { id: 14, assetId: 11, partId: 26, standardQty: 1 },
    { id: 15, assetId: 14, partId: 12, standardQty: 1 },
    { id: 16, assetId: 14, partId: 13, standardQty: 1 },
  ];

  // 10 Planos Preventivos (inclui vencendo esta semana e 2 atrasados para alertas!)
  const preventivePlans: PreventivePlan[] = [
    {
      id: 1,
      code: 'PREV-001',
      assetId: 1,
      responsibleId: 1,
      title: 'Preventiva Mensal Hidráulica e Segurança NR-12 — Atom SE-25C',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      lastExecutionAt: dateOnlyOffset(-34),
      nextExecutionAt: dateOnlyOffset(-4), // atrasada!
      tasks: [
        'Verificar nível, temperatura e aspecto do óleo hidráulico ISO VG 68',
        'Testar cortina de luz e comando bimanual NR-12',
        'Inspecionar mangueiras e conexões quanto a microvazamentos',
        'Limpar trocador de calor e filtro de retorno',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 2,
      code: 'PREV-002',
      assetId: 2,
      responsibleId: 1,
      title: 'Preventiva Hidráulica Trimestral — Comelz TP-400',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 90,
      leadDays: 7,
      lastExecutionAt: dateOnlyOffset(-90),
      nextExecutionAt: dateOnlyOffset(0), // vence hoje (alerta 0 dias)!
      tasks: [
        'Coletar amostra de óleo para análise de contaminação',
        'Substituir elemento filtrante 10 micra',
        'Medir pressão máxima na válvula de alívio (180 bar)',
        'Verificar folga das guias lineares da ponte móvel',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 3,
      code: 'PREV-003',
      assetId: 4,
      responsibleId: 4,
      title: 'Calibração de Eixos e Cabeçote CNC — Teseo LC-2200',
      routeType: 'inspecao',
      frequencyType: 'dias',
      intervalValue: 45,
      leadDays: 5,
      lastExecutionAt: dateOnlyOffset(-44),
      nextExecutionAt: dateOnlyOffset(1), // vence amanhã (alerta 1 dia)!
      tasks: [
        'Calibrar ponto zero dos eixos X/Y/Z',
        'Inspecionar desgaste de correias HTD e guias lineares',
        'Limpar sensores ópticos e câmera de projeção',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 4,
      code: 'PREV-004',
      assetId: 5,
      responsibleId: 2,
      title: 'Rota de Lubrificação e Ajuste Lançadeira — Linha Costura',
      routeType: 'lubrificacao',
      frequencyType: 'dias',
      intervalValue: 15,
      leadDays: 3,
      lastExecutionAt: dateOnlyOffset(-18),
      nextExecutionAt: dateOnlyOffset(-3), // atrasada!
      tasks: [
        'Limpar cárter e repor óleo branco fino na bomba da lançadeira',
        'Conferir sincronismo agulha x lançadeira',
        'Verificar tensão da correia do servo motor',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 5,
      code: 'PREV-005',
      assetId: 7,
      responsibleId: 4,
      title: 'Preventiva Sistema Pneumático e Cabeçote — Jack CNC',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 7,
      lastExecutionAt: dateOnlyOffset(-23),
      nextExecutionAt: dateOnlyOffset(7), // vence em 7 dias (alerta 7 dias)!
      tasks: [
        'Drenar copo do lubrifil e regular pressão para 6 bar',
        'Verificar sensores de fim de curso do bastidor',
        'Limpar cooler do driver eletrônico',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 6,
      code: 'PREV-006',
      assetId: 10,
      responsibleId: 5,
      title: 'Rota Semanal de Inspeção — Esteira Principal Montagem 32m',
      routeType: 'inspecao',
      frequencyType: 'dias',
      intervalValue: 7,
      leadDays: 2,
      lastExecutionAt: dateOnlyOffset(-5),
      nextExecutionAt: dateOnlyOffset(2), // próxima da PREV-011 mensal (MON-EST-01)!
      tasks: [
        'Inspecionar alinhamento e tensionamento da lona transportadora',
        'Verificar ruído e temperatura dos rolamentos 6205 e motoredutor',
        'Testar botões de emergência ao longo dos 32 metros',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 7,
      code: 'PREV-007',
      assetId: 11,
      responsibleId: 7,
      title: 'Preventiva por Horímetro (500h) — Injetora Solado MG-16R',
      routeType: 'preventiva',
      frequencyType: 'horas',
      intervalValue: 500,
      leadDays: 7,
      lastExecutionAt: dateOnlyOffset(-32),
      nextExecutionAt: dateOnlyOffset(3),
      tasks: [
        'Calibrar termopares das 16 estações e zonas de aquecimento',
        'Limpar bicos injetores e verificar válvulas proporcionais',
        'Reapertar contatos de potência das resistências no painel',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 8,
      code: 'PREV-008',
      assetId: 13,
      responsibleId: 6,
      title: 'Inspeção Elétrica e Lâmpadas UV — Túnel Secagem Orisol',
      routeType: 'inspecao',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      lastExecutionAt: dateOnlyOffset(-25),
      nextExecutionAt: dateOnlyOffset(5),
      tasks: [
        'Medir corrente das lâmpadas UV e resistências por zona',
        'Limpar refletores parabólicos e dutos de exaustão',
        'Conferir calibração do pirômetro controlador de temperatura',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 9,
      code: 'PREV-009',
      assetId: 14,
      responsibleId: 5,
      title: 'Preventiva 2000h Compressor Parafuso — Atlas Copco GA-30',
      routeType: 'preventiva',
      frequencyType: 'horas',
      intervalValue: 2000,
      leadDays: 10,
      lastExecutionAt: dateOnlyOffset(-50),
      nextExecutionAt: dateOnlyOffset(10),
      tasks: [
        'Substituir filtro de ar, filtro de óleo e separador ar/óleo',
        'Trocar óleo sintético Rotor e testar purgador eletrônico',
        'Inspecionar trocador radiador e válvula termostática',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 10,
      code: 'PREV-010',
      assetId: 3,
      responsibleId: 8,
      title: 'Termografia Elétrica Trimestral — Painéis Balancim e Corte',
      routeType: 'lubrificacao',
      frequencyType: 'dias',
      intervalValue: 90,
      leadDays: 7,
      lastExecutionAt: dateOnlyOffset(-76),
      nextExecutionAt: dateOnlyOffset(14),
      tasks: [
        'Executar termografia nos contatores, disjuntores e barramentos',
        'Lubrificar mancais do cabeçote móvel com graxa EP-2',
        'Registrar relatório fotográfico de temperatura máxima',
      ],
      active: true,
      deletedAt: null,
    },
    {
      id: 11,
      code: 'PREV-011',
      assetId: 10,
      responsibleId: 1,
      title: 'Preventiva Mensal Redutor e Rolamentos — Esteira Principal Montagem 32m',
      routeType: 'preventiva',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      lastExecutionAt: dateOnlyOffset(-26),
      nextExecutionAt: dateOnlyOffset(4), // 2 dias após PREV-006 na mesma máquina -> sugestão de agrupar!
      tasks: [
        'Verificar nível de óleo e folga no motoredutor da esteira',
        'Reapertar mancais tensores e alinhar roletes de retorno',
        'Lubrificar correntes de acionamento com graxa EP-2',
      ],
      active: true,
      deletedAt: null,
    },
  ];

  // 60 Ordens de Serviço realistas distribuídas nos últimos 6 meses e em todos os status
  const workOrders: WorkOrder[] = [];
  const workOrderChecklistItems: WorkOrderChecklistItem[] = [];
  const workOrderLaborLogs: WorkOrderLaborLog[] = [];
  const stockMovements: StockMovement[] = [];
  const partReservations: PartReservation[] = [];

  const orderTypes: WorkOrderType[] = [
    'corretiva_emergencial',
    'corretiva_planejada',
    'preventiva',
    'preditiva',
    'inspecao',
    'melhoria',
    'parada_programada',
  ];

  const openStatuses: WorkOrderStatus[] = [
    'aberta',
    'planejada',
    'programada',
    'em_execucao',
    'pausada',
    'aguardando_peca',
    'aguardando_terceiro',
  ];

  const scenarios: Array<{
    assetId: number;
    type: WorkOrderType;
    priority: WorkOrderPriority;
    desc: string;
    symptom: string;
    failureMode: string;
    rootCause: string;
    action: string;
    techId: number;
    estH: number;
    downtimeH: number;
    partId: number | null;
    partQty: number;
    thirdParty: number;
  }> = [
    {
      assetId: 2,
      type: 'corretiva_emergencial',
      priority: 'emergencial',
      desc: 'Queda brusca de pressão hidráulica na ponte móvel durante corte de couro',
      symptom: 'Manômetro oscilando abaixo de 60 bar e ruído de cavitação',
      failureMode: 'Vazamento / Perda de Pressão Hidráulica',
      rootCause: 'Desgaste interno das palhetas da bomba hidráulica e filtro obstruído',
      action: 'Substituição da bomba hidráulica, troca do filtro 10 micra e purga do sistema',
      techId: 1,
      estH: 5,
      downtimeH: 6.5,
      partId: 1,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 11,
      type: 'corretiva_emergencial',
      priority: 'emergencial',
      desc: 'Alarme de subtemperatura na estação 07 da injetora de solado PU/TR',
      symptom: 'Material solidificando no bico injetor e parada automática do carrossel',
      failureMode: 'Curto / Sobrecarga / Falha Elétrica',
      rootCause: 'Termopar tipo J rompido por fadiga térmica e resistência em curto',
      action: 'Troca do termopar, substituição da resistência coleira 1200W e recalibração',
      techId: 6,
      estH: 3.5,
      downtimeH: 4.0,
      partId: 25,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 6,
      type: 'corretiva_planejada',
      priority: 'alta',
      desc: 'Quebra recorrente de linha e ruído metálico na caixa da lançadeira',
      symptom: 'Pontos falhando e folga axial perceptível no eixo da lançadeira',
      failureMode: 'Desgaste / Fadiga Mecânica',
      rootCause: 'Acúmulo de poeira de couro / resíduos no mecanismo de lubrificação',
      action: 'Desmontagem, limpeza química, troca da lançadeira e ajuste de sincronismo',
      techId: 2,
      estH: 2.5,
      downtimeH: 2.0,
      partId: 18,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 10,
      type: 'corretiva_emergencial',
      priority: 'alta',
      desc: 'Desalinhamento e travamento de rolete tensor na esteira de montagem',
      symptom: 'Correia transportadora raspando na lateral e desarme do disjuntor motor',
      failureMode: 'Desgaste / Fadiga Mecânica',
      rootCause: 'Rolamento 6205 travado por falta de lubrificação',
      action: 'Substituição de 2 rolamentos 6205-2RS e realinhamento da lona transportadora',
      techId: 5,
      estH: 3.0,
      downtimeH: 3.2,
      partId: 7,
      partQty: 2,
      thirdParty: 0,
    },
    {
      assetId: 1,
      type: 'preventiva',
      priority: 'media',
      desc: 'Manutenção preventiva mensal — Prensa Atom SE-25C e cortina NR-12',
      symptom: 'Inspeção programada de rotina preventiva',
      failureMode: 'Preventiva Programada',
      rootCause: 'Plano preventivo periódico executado conforme cronograma',
      action: 'Troca de óleo hidráulico, limpeza de filtro e validação da cortina de luz',
      techId: 1,
      estH: 3.0,
      downtimeH: 1.5,
      partId: 11,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 4,
      type: 'corretiva_planejada',
      priority: 'alta',
      desc: 'Erro de posicionamento no eixo Y da mesa de corte CNC Teseo',
      symptom: 'Desvio de 1,8mm no corte de peças e alarme no servoacionamento',
      failureMode: 'Falha de Sensor / CLP / Automação',
      rootCause: 'Sensor indutivo de referência com cabo esmagado na esteira porta-cabos',
      action: 'Substituição do sensor indutivo M12 e conferência de repetibilidade CNC',
      techId: 4,
      estH: 2.5,
      downtimeH: 2.2,
      partId: 3,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 14,
      type: 'preventiva',
      priority: 'media',
      desc: 'Revisão 2000h Compressor Atlas Copco GA-30 VSD+',
      symptom: 'Alerta de horas no controlador Elektronikon',
      failureMode: 'Preventiva Programada',
      rootCause: 'Manutenção preventiva por horímetro atingido',
      action: 'Substituição de filtro separador e óleo sintético Rotor com teste de carga',
      techId: 5,
      estH: 4.0,
      downtimeH: 2.0,
      partId: 13,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 13,
      type: 'corretiva_emergencial',
      priority: 'alta',
      desc: 'Lâmpada UV da zona 4 apagada reduzindo ativação de adesivo',
      symptom: 'Solados descolando no teste de tração pós-túnel',
      failureMode: 'Curto / Sobrecarga / Falha Elétrica',
      rootCause: 'Fim de vida útil da lâmpada quartzo UV e contator com contatos carbonizados',
      action: 'Troca da lâmpada UV 1500W e substituição do contator tripolar 25A',
      techId: 3,
      estH: 2.0,
      downtimeH: 1.8,
      partId: 23,
      partQty: 1,
      thirdParty: 0,
    },
    {
      assetId: 3,
      type: 'preditiva',
      priority: 'baixa',
      desc: 'Inspeção termográfica trimestral no painel do Balancim Hidráulico',
      symptom: 'Monitoramento preditivo de temperatura em barramentos',
      failureMode: 'Preditiva Programada',
      rootCause: 'Ponto quente identificado em borne de contator (74°C)',
      action: 'Reaperto de conexões de potência e limpeza com limpa-contato',
      techId: 8,
      estH: 1.5,
      downtimeH: 0.5,
      partId: null,
      partQty: 0,
      thirdParty: 0,
    },
    {
      assetId: 9,
      type: 'melhoria',
      priority: 'baixa',
      desc: 'Instalação de proteção lateral acrílica e guia centradora na esteira de costura',
      symptom: 'Queda eventual de caixas de cabedal durante transferência',
      failureMode: 'Melhoria de Processo / Segurança',
      rootCause: 'Ausência de guia de contenção na curva de saída',
      action: 'Fabricação e fixação de guia lateral e ajuste de velocidade no inversor',
      techId: 2,
      estH: 4.0,
      downtimeH: 1.0,
      partId: 10,
      partQty: 1,
      thirdParty: 350,
    },
  ];

  let checklistId = 1;
  let laborId = 1;
  let moveId = 1;
  let resId = 1;

  for (let i = 1; i <= 60; i++) {
    const scen = scenarios[(i - 1) % scenarios.length];
    const isCompleted = i <= 42;
    const isCancelled = i === 60;

    // Datas espalhadas ao longo de 6 meses (-170 dias até +7 dias)
    const openedDaysAgo = isCompleted ? Math.round(170 - (i * 165) / 42) : Math.round(18 - (i - 42));
    const openedAt = daysOffsetISO(-openedDaysAgo, 8 + (i % 8));
    const dueDaysOffset = isCompleted ? -openedDaysAgo + 3 : i % 4 === 0 ? -2 : 3 + (i % 6);
    const dueDate = daysOffsetISO(dueDaysOffset, 17);

    let status: WorkOrderStatus = 'concluida';
    if (isCancelled) {
      status = 'cancelada';
    } else if (!isCompleted) {
      // Garantir que todos os status ativos estejam presentes
      status = openStatuses[(i - 43) % openStatuses.length];
    }

    // Forçar as duas máquinas paradas (id 2 e 11) terem OS abertas/em execução/aguardando peça
    let assetId = scen.assetId;
    if (i === 43) {
      assetId = 2;
      status = 'aguardando_peca';
    } else if (i === 44) {
      assetId = 11;
      status = 'em_execucao';
    } else if (i === 45) {
      assetId = 6;
      status = 'em_execucao';
    } else if (i === 46) {
      assetId = 1;
      status = 'aberta';
    }

    const tech = technicians.find((t) => t.id === scen.techId)!;
    const actualHours = isCompleted ? round2(scen.estH * (0.85 + ((i % 4) * 0.1))) : status === 'em_execucao' ? 1.5 : 0;
    const downtimeHours = isCompleted ? scen.downtimeH : status === 'aguardando_peca' ? 4.5 : 0;

    const woLabor: WorkOrderLaborLog[] = [];
    if (actualHours > 0) {
      const log: WorkOrderLaborLog = {
        id: laborId++,
        workOrderId: i,
        technicianId: tech.id,
        startedAt: openedAt,
        endedAt: daysOffsetISO(-openedDaysAgo, 8 + (i % 8) + Math.ceil(actualHours)),
        hours: actualHours,
        calculatedCost: round2(actualHours * tech.hourlyCost),
      };
      workOrderLaborLogs.push(log);
      woLabor.push(log);
    }

    const woMoves: StockMovement[] = [];
    if (isCompleted && scen.partId) {
      const part = parts.find((p) => p.id === scen.partId)!;
      const move: StockMovement = {
        id: moveId++,
        partId: part.id,
        workOrderId: i,
        userId: 7,
        movementType: 'saida_os',
        quantity: scen.partQty,
        unitCost: part.unitCost,
        notes: `Baixa automática na OS-${String(i).padStart(4, '0')}`,
        createdAt: openedAt,
      };
      stockMovements.push(move);
      woMoves.push(move);
    }

    if (status === 'planejada' || status === 'programada') {
      if (scen.partId) {
        partReservations.push({
          id: resId++,
          partId: scen.partId,
          workOrderId: i,
          quantity: scen.partQty,
          status: 'reservada',
          createdAt: openedAt,
        });
      }
    }

    const thirdPartyCost = isCompleted ? scen.thirdParty : 0;
    const costSummary = calculateWorkOrderCost(woLabor, woMoves, thirdPartyCost);

    const woType: WorkOrderType =
      i % 15 === 0
        ? 'parada_programada'
        : scen.type;

    workOrders.push({
      id: i,
      code: `OS-${String(i).padStart(4, '0')}`,
      assetId,
      requestId: null,
      requesterId: i % 2 === 0 ? 6 : 3,
      responsibleId: i === 46 || i === 50 ? null : tech.id, // algumas OS sem responsável para alerta!
      specialtyId: tech.specialtyId,
      orderType: woType,
      priority: scen.priority,
      status,
      description: `${scen.desc} (${i <= 42 ? 'Registro Histórico' : 'Em Atendimento'})`,
      teamName: tech.specialtyId === 1 ? 'Equipe Mecânica' : tech.specialtyId === 2 ? 'Equipe Elétrica' : 'Equipe Automação',
      dueDate,
      estimatedHours: scen.estH,
      actualHours: costSummary.actualHours,
      downtimeHours,
      symptom: scen.symptom,
      failureMode: scen.failureMode,
      rootCause: isCompleted ? scen.rootCause : '',
      actionTaken: isCompleted ? scen.action : '',
      noPartsUsedConfirmed: isCompleted && !scen.partId,
      laborCost: costSummary.laborCost,
      partsCost: costSummary.partsCost,
      thirdPartyCost: costSummary.thirdPartyCost,
      totalCost: costSummary.totalCost,
      openedAt,
      completedAt: isCompleted ? daysOffsetISO(-openedDaysAgo, 15) : null,
      deletedAt: null,
    });

    workOrderChecklistItems.push(
      {
        id: checklistId++,
        workOrderId: i,
        label: 'Bloqueio e etiquetagem LOTO executados com segurança',
        checked: isCompleted || status === 'em_execucao',
        evidencePhotoUrl: '',
        sortOrder: 1,
      },
      {
        id: checklistId++,
        workOrderId: i,
        label: 'Inspeção de componentes, fixações e limpeza da área',
        checked: isCompleted,
        evidencePhotoUrl: '',
        sortOrder: 2,
      },
      {
        id: checklistId++,
        workOrderId: i,
        label: 'Teste funcional acompanhado pela produção antes da liberação',
        checked: isCompleted,
        evidencePhotoUrl: '',
        sortOrder: 3,
      },
    );
  }

  // Solicitações de Serviço
  const serviceRequests: ServiceRequest[] = [
    {
      id: 1,
      code: 'SS-0001',
      assetId: 2,
      requesterId: 6,
      description: 'Prensa Comelz TP-400 perdeu força no corte de solas e está vazando óleo próximo ao bloco.',
      photoUrl: '',
      urgency: 'critica',
      productionImpact: 'parada_total',
      status: 'aprovada',
      rejectionReason: '',
      reviewedBy: 4,
      workOrderId: 43,
      createdAt: daysOffsetISO(-3, 9),
      updatedAt: daysOffsetISO(-3, 10),
      deletedAt: null,
    },
    {
      id: 2,
      code: 'SS-0002',
      assetId: 5,
      requesterId: 6,
      description: 'Ruído anormal no pedal eletrônico e aquecimento leve no motor da máquina de coluna Pfaff.',
      photoUrl: '',
      urgency: 'alta',
      productionImpact: 'reducao_velocidade',
      status: 'em_analise',
      rejectionReason: '',
      reviewedBy: 4,
      workOrderId: null,
      createdAt: daysOffsetISO(-1, 14),
      updatedAt: daysOffsetISO(-1, 15),
      deletedAt: null,
    },
    {
      id: 3,
      code: 'SS-0003',
      assetId: 12,
      requesterId: 6,
      description: 'Mordente esquerdo da conformadora Cerim apresentando leve folga na pinça.',
      photoUrl: '',
      urgency: 'media',
      productionImpact: 'sem_impacto',
      status: 'aberta',
      rejectionReason: '',
      reviewedBy: null,
      workOrderId: null,
      createdAt: daysOffsetISO(0, 8),
      updatedAt: daysOffsetISO(0, 8),
      deletedAt: null,
    },
    {
      id: 4,
      code: 'SS-0004',
      assetId: 8,
      requesterId: 6,
      description: 'Solicitação de ajuste na mesa da chanfradeira — verificado que era regulagem operacional do guia.',
      photoUrl: '',
      urgency: 'baixa',
      productionImpact: 'sem_impacto',
      status: 'rejeitada',
      rejectionReason: 'Ajuste de guia lateral faz parte do setup operacional padrão (OPL-002).',
      reviewedBy: 4,
      workOrderId: null,
      createdAt: daysOffsetISO(-5, 11),
      updatedAt: daysOffsetISO(-5, 13),
      deletedAt: null,
    },
  ];
  workOrders[42].requestId = 1;

  // Fornecedores
  const suppliers: Supplier[] = [
    {
      id: 1,
      name: 'HidraSul Componentes Hidráulicos Ltda.',
      cnpj: '12.345.678/0001-90',
      contactName: 'Sérgio Mattos',
      phone: '(16) 3721-4400',
      email: 'vendas@hidrasul.com.br',
      avgLeadTimeDays: 4,
      rating: 4.8,
      deletedAt: null,
    },
    {
      id: 2,
      name: 'EletroFranca Automação e Comandos S.A.',
      cnpj: '23.456.789/0001-12',
      contactName: 'Camila Andrade',
      phone: '(16) 3702-8810',
      email: 'comercial@eletrofranca.com.br',
      avgLeadTimeDays: 3,
      rating: 4.6,
      deletedAt: null,
    },
    {
      id: 3,
      name: 'CalçaTec Peças de Costura e Corte',
      cnpj: '34.567.890/0001-55',
      contactName: 'Roberto Fagundes',
      phone: '(16) 3711-2900',
      email: 'pedidos@calcatec.com.br',
      avgLeadTimeDays: 2,
      rating: 4.9,
      deletedAt: null,
    },
    {
      id: 4,
      name: 'Rolamentos Brasil Distribuidora Industrial',
      cnpj: '45.678.901/0001-33',
      contactName: 'Marcelo Prado',
      phone: '(11) 4003-9182',
      email: 'atendimento@rolamentosbrasil.com.br',
      avgLeadTimeDays: 5,
      rating: 4.4,
      deletedAt: null,
    },
  ];

  // Pedidos de Compra
  const purchaseRequests: PurchaseRequest[] = [
    {
      id: 1,
      code: 'PC-0001',
      partId: 1,
      workOrderId: 43,
      supplierId: 1,
      requesterId: 7,
      quantity: 2,
      unitPrice: 4250.0,
      totalPrice: 8500.0,
      status: 'pedido',
      notes: 'Urgente para reposição da Prensa Comelz TP-400 parada',
      createdAt: daysOffsetISO(-2, 11),
      updatedAt: daysOffsetISO(-1, 14),
      deletedAt: null,
    },
    {
      id: 2,
      code: 'PC-0002',
      partId: 13,
      workOrderId: null,
      supplierId: 1,
      requesterId: 7,
      quantity: 2,
      unitPrice: 890.0,
      totalPrice: 1780.0,
      status: 'aprovacao',
      notes: 'Reposição de estoque mínimo — Filtro separador GA-30',
      createdAt: daysOffsetISO(-3, 9),
      updatedAt: daysOffsetISO(-2, 16),
      deletedAt: null,
    },
    {
      id: 3,
      code: 'PC-0003',
      partId: 8,
      workOrderId: null,
      supplierId: 4,
      requesterId: 7,
      quantity: 8,
      unitPrice: 94.0,
      totalPrice: 752.0,
      status: 'cotacao',
      notes: 'Reposição rolamento 6308 abaixo do ponto de pedido',
      createdAt: daysOffsetISO(-1, 10),
      updatedAt: daysOffsetISO(-1, 10),
      deletedAt: null,
    },
    {
      id: 4,
      code: 'PC-0004',
      partId: 26,
      workOrderId: 44,
      supplierId: 3,
      requesterId: 3,
      quantity: 2,
      unitPrice: 1650.0,
      totalPrice: 3300.0,
      status: 'solicitacao',
      notes: 'Bico injetor reserva célula solado MG-16R',
      createdAt: daysOffsetISO(0, 9),
      updatedAt: daysOffsetISO(0, 9),
      deletedAt: null,
    },
  ];

  // Análises de Falha (5 Porquês + Plano de Ação)
  const failureAnalyses: FailureAnalysis[] = [
    {
      id: 1,
      code: 'AF-0001',
      workOrderId: 43,
      assetId: 2,
      responsibleId: 2,
      problemStatement: 'Perda severa de pressão hidráulica e parada da Prensa Comelz TP-400 durante turno de produção.',
      whys: [
        '1º Por quê? A bomba hidráulica apresentou cavitação e desgaste prematuro das palhetas.',
        '2º Por quê? O filtro de sucção/retorno de 10 micra estava saturado restringindo o fluxo.',
        '3º Por quê? O óleo hidráulico apresentava partículas metálicas e umidade acima do limite.',
        '4º Por quê? A troca do filtro na preventiva trimestral anterior foi postergada por falta de peça.',
        '5º Por quê? O ponto de reposição do filtro no almoxarifado estava abaixo do tempo de entrega do fornecedor.',
      ],
      actionPlans: [
        { id: 'act-1', action: 'Recalcular ponto de reposição dos filtros críticos para 6 unidades', owner: 'Antônio Ribeiro', dueDate: dateOnlyOffset(4), status: 'em_andamento' },
        { id: 'act-2', action: 'Implantar coleta trimestral de análise de óleo na Prensa TP-400', owner: 'Rodrigo Vasconcelos', dueDate: dateOnlyOffset(10), status: 'pendente' },
      ],
      status: 'em_andamento',
      createdAt: daysOffsetISO(-2, 16),
      deletedAt: null,
    },
    {
      id: 2,
      code: 'AF-0002',
      workOrderId: 44,
      assetId: 11,
      responsibleId: 4,
      problemStatement: 'Falha repetitiva em termopares e resistências da Injetora Rotativa MG-16R.',
      whys: [
        '1º Por quê? O cabo do termopar rompeu junto ao bloco aquecido da estação 07.',
        '2º Por quê? O cabeamento flexível sofre torção constante a cada giro do carrossel.',
        '3º Por quê? A guia protetora espiral estava ressecada e ausente na estação 07.',
        '4º Por quê? Não havia item de inspeção de chicotes no checklist quinzenal.',
        '5º Por quê? O plano preventivo antigo focava apenas em parâmetros térmicos no IHM.',
      ],
      actionPlans: [
        { id: 'act-3', action: 'Instalar malha de proteção térmica e prensa-cabo rotativo nas 16 estações', owner: 'Thiago Moreira', dueDate: dateOnlyOffset(7), status: 'em_andamento' },
        { id: 'act-4', action: 'Atualizar checklist da PREV-007 incluindo inspeção visual de chicotes', owner: 'Rodrigo Vasconcelos', dueDate: dateOnlyOffset(2), status: 'concluida' },
      ],
      status: 'em_andamento',
      createdAt: daysOffsetISO(-4, 11),
      deletedAt: null,
    },
  ];

  // TPM / Melhoria Contínua
  const tpmTags: TpmTag[] = [
    {
      id: 1,
      code: 'ETQ-001',
      assetId: 1,
      reporterId: 6,
      assignedToId: 1,
      tagColor: 'vermelha',
      category: 'Vazamento / Segurança',
      description: 'Pequeno gotejamento de óleo hidráulico na base traseira da Prensa Atom SE-25C.',
      photoUrl: '',
      status: 'em_tratamento',
      correctiveAction: 'Programada substituição de anel O-ring na parada de sábado.',
      createdAt: daysOffsetISO(-3, 10),
      deletedAt: null,
    },
    {
      id: 2,
      code: 'ETQ-002',
      assetId: 5,
      reporterId: 6,
      assignedToId: 2,
      tagColor: 'azul',
      category: 'Limpeza / Contaminação',
      description: 'Acúmulo de fiapos de linha e pó de couro sob o protetor de correia.',
      photoUrl: '',
      status: 'aberta',
      correctiveAction: '',
      createdAt: daysOffsetISO(-1, 13),
      deletedAt: null,
    },
    {
      id: 3,
      code: 'ETQ-003',
      assetId: 10,
      reporterId: 6,
      assignedToId: 5,
      tagColor: 'amarela',
      category: 'Acesso / Ergonomia',
      description: 'Visor de velocidade da esteira com acrílico riscado dificultando leitura.',
      photoUrl: '',
      status: 'resolvida',
      correctiveAction: 'Acrílico substituído e iluminação interna do painel instalada.',
      createdAt: daysOffsetISO(-9, 15),
      deletedAt: null,
    },
  ];

  const tpmAutonomousRoutines: TpmAutonomousRoutine[] = [
    {
      id: 1,
      assetId: 1,
      title: 'Checklist Autônomo Diário — Prensa Atom SE-25C',
      frequency: 'diaria',
      lilaSteps: [
        { step: 'Limpar mesa de corte e remover retalhos de couro da guia', category: 'Limpeza', ok: true },
        { step: 'Inspecionar visualmente mangueiras e nível de óleo no visor', category: 'Inspeção', ok: true },
        { step: 'Aplicar gota de óleo nos pinos da articulação do braço', category: 'Lubrificação', ok: true },
        { step: 'Conferir aperto dos manípulos do bimanual de segurança', category: 'Aperto', ok: false },
      ],
      lastExecutedAt: daysOffsetISO(-1, 7),
      executorId: 6,
      deletedAt: null,
    },
    {
      id: 2,
      assetId: 5,
      title: 'Rotina Autônoma Semanal — Posto de Costura Pfaff 591',
      frequency: 'semanal',
      lilaSteps: [
        { step: 'Limpar caixa de bobina e dentes impelentes com pincel', category: 'Limpeza', ok: true },
        { step: 'Verificar visor de fluxo de óleo no topo do cabeçote', category: 'Inspeção', ok: true },
        { step: 'Lubrificar barra de agulha conforme ponto verde', category: 'Lubrificação', ok: false },
        { step: 'Verificar fixação da mesa e batente de joelheira', category: 'Aperto', ok: true },
      ],
      lastExecutedAt: daysOffsetISO(-4, 7),
      executorId: 6,
      deletedAt: null,
    },
  ];

  const tpmOpls: TpmOpl[] = [
    {
      id: 1,
      code: 'OPL-001',
      assetId: 1,
      authorId: 5,
      title: 'Como verificar o nível e temperatura do óleo hidráulico antes do turno',
      category: 'conhecimento_basico',
      keyPoint: 'O nível deve estar entre as marcas MIN e MAX no visor com o braço em repouso.',
      description: 'Antes de ligar a prensa Atom, observe o visor lateral. Óleo leitoso indica entrada de água; temperatura acima de 55°C exige acionamento imediato da manutenção.',
      safetyAlert: 'Nunca abra a tampa do reservatório com a máquina pressurizada ou quente.',
      createdAt: daysOffsetISO(-30),
      deletedAt: null,
    },
    {
      id: 2,
      code: 'OPL-002',
      assetId: 8,
      authorId: 2,
      title: 'Regulagem correta da guia lateral da Chanfradeira Fortuna',
      category: 'caso_melhoria',
      keyPoint: 'Manter folga de 0,5mm entre a lâmina circular e o rolete alimentador.',
      description: 'A regulagem pelo manípulo graduado evita mordida no couro e elimina acionamentos falsos para a equipe de manutenção.',
      safetyAlert: 'Utilize luva anticorte ao limpar próximo à lâmina circular desligada.',
      createdAt: daysOffsetISO(-18),
      deletedAt: null,
    },
    {
      id: 3,
      code: 'OPL-003',
      assetId: 11,
      authorId: 4,
      title: 'Procedimento seguro de limpeza de bico na Injetora MG-16R',
      category: 'caso_problema',
      keyPoint: 'Sempre utilizar espátula de latão macio e EPI térmico completo.',
      description: 'Evita danos à ponta cônica do bico aquecido e previne paradas não programadas por entupimento.',
      safetyAlert: 'Temperatura do bico acima de 190°C — risco severo de queimadura.',
      createdAt: daysOffsetISO(-10),
      deletedAt: null,
    },
  ];

  // Atualizar classificação ABC dinâmica a partir do seed
  const abcResult = calculateAbcClassification(parts, stockMovements);
  for (const item of abcResult) {
    const part = parts.find((p) => p.id === item.partId);
    if (part) part.abcClass = item.abcClass;
  }

  const notifications: NotificationItem[] = [
    {
      id: 1,
      companyId: 1,
      type: 'os_emergencial',
      severity: 'critical',
      title: 'OS EMERGENCIAL OS-0044 Aberta',
      message: 'MON-INJ-02 parada: falha de aquecimento em zona 3 da Injetora Rotativa MG-16R.',
      moduleLink: 'ordens_servico',
      targetEntityId: 44,
      assetId: 11,
      assetTag: 'MON-INJ-02',
      assetName: 'Injetora Rotativa de Solado PU/TR 16 Estações',
      targetRoles: ['gestor', 'supervisor'],
      targetUserIds: [5],
      readByUserIds: [],
      dedupeKey: 'os_emergencial:44',
      createdAt: daysOffsetISO(0, 9),
    },
    {
      id: 2,
      companyId: 1,
      type: 'os_atribuida',
      severity: 'info',
      title: 'OS OS-0046 atribuída a você',
      message: 'João Paulo Ferreira — COR-PRN-01: revisão de pressão no comando bimanual.',
      moduleLink: 'ordens_servico',
      targetEntityId: 46,
      assetId: 1,
      assetTag: 'COR-PRN-01',
      assetName: 'Prensa Hidráulica de Corte Braço Giratório',
      targetUserIds: [5],
      readByUserIds: [],
      createdAt: daysOffsetISO(0, 8),
    },
    {
      id: 3,
      companyId: 1,
      type: 'nova_solicitacao',
      severity: 'info',
      title: 'Nova Solicitação SS-0003',
      message: 'Juliana Costa Lima abriu solicitação (média) para MON-CON-03 — folga na pinça.',
      moduleLink: 'solicitacoes',
      targetEntityId: 3,
      assetId: 12,
      assetTag: 'MON-CON-03',
      assetName: 'Máquina Conformadora de Bico e Traseiro',
      targetRoles: ['supervisor', 'gestor', 'pcm'],
      readByUserIds: [],
      createdAt: daysOffsetISO(0, 8),
    },
    {
      id: 4,
      companyId: 1,
      type: 'preventivas_agrupaveis',
      severity: 'info',
      title: 'Agrupar preventivas semanal e mensal em MON-EST-01',
      message: 'PREV-006 (Semanal, 19/12/2026) e PREV-011 (Mensal, 21/12/2026) estão a 2 dias de distância na Esteira Principal 32m.',
      moduleLink: 'preventivas',
      targetEntityId: 6,
      assetId: 10,
      assetTag: 'MON-EST-01',
      assetName: 'Esteira Principal de Montagem e Calçado 32m',
      targetRoles: ['pcm', 'supervisor', 'gestor', 'admin'],
      readByUserIds: [],
      dedupeKey: `merge:10:6-11:${dateOnlyOffset(2)}_${dateOnlyOffset(4)}`,
      mergeData: {
        assetId: 10,
        planIds: [6, 11],
        planCodes: ['PREV-006', 'PREV-011'],
        suggestedDate: dateOnlyOffset(2),
        decision: 'pendente',
      },
      createdAt: daysOffsetISO(0, 7),
    },
    {
      id: 5,
      companyId: 1,
      type: 'assinatura_vencendo',
      severity: 'warning',
      title: 'Assinatura Enterprise Industrial vencendo',
      message: `A assinatura de Calçados Brasil Industrial Ltda. vence em 8 dia(s) (${dateOnlyOffset(8).split('-').reverse().join('/')}).`,
      moduleLink: 'administracao',
      targetEntityId: 1,
      assetId: null,
      assetTag: 'Calçados Brasil Industrial Ltda.',
      assetName: 'Enterprise Industrial',
      superAdminOnly: true,
      readByUserIds: [],
      dedupeKey: `assinatura_vencendo:1:${dateOnlyOffset(8)}`,
      createdAt: daysOffsetISO(0, 7),
    },
    {
      id: 6,
      companyId: 1,
      type: 'planejada_proxima',
      severity: 'warning',
      title: 'Preventiva PREV-002 · Execução programada para HOJE',
      message: 'Preventiva Hidráulica Trimestral — Comelz TP-400 (COR-PRN-02).',
      moduleLink: 'preventivas',
      targetEntityId: 2,
      assetId: 2,
      assetTag: 'COR-PRN-02',
      assetName: 'Prensa Hidráulica Ponte Móvel 25T',
      targetRoles: ['pcm', 'supervisor', 'gestor'],
      targetUserIds: [5],
      readByUserIds: [],
      dedupeKey: `planejada_proxima:plan:2:d0:${dateOnlyOffset(0)}`,
      createdAt: daysOffsetISO(0, 6),
    },
    {
      id: 7,
      companyId: 1,
      type: 'preventiva_atrasada',
      severity: 'warning',
      title: 'Preventiva Atrasada · PREV-001',
      message: 'Preventiva Mensal Hidráulica e Segurança NR-12 — Atom SE-25C está atrasada há 4 dia(s).',
      moduleLink: 'preventivas',
      targetEntityId: 1,
      assetId: 1,
      assetTag: 'COR-PRN-01',
      assetName: 'Prensa Hidráulica de Corte Braço Giratório',
      targetRoles: ['pcm', 'supervisor', 'gestor'],
      readByUserIds: [],
      dedupeKey: `preventiva_atrasada:plan:1:${dateOnlyOffset(0)}`,
      createdAt: daysOffsetISO(0, 6),
    },
    {
      id: 8,
      companyId: 1,
      type: 'estoque_minimo',
      severity: 'warning',
      title: 'Estoque Mínimo · PEC-001',
      message: 'Bomba Hidráulica de Pistões Axiais 18cc com saldo 1 UN (mínimo 2 UN).',
      moduleLink: 'estoque',
      targetEntityId: 1,
      assetId: null,
      assetTag: 'PEC-001',
      assetName: 'Bomba Hidráulica de Pistões Axiais 18cc',
      targetRoles: ['almoxarife', 'pcm', 'gestor'],
      readByUserIds: [],
      dedupeKey: `estoque_minimo:part:1:${dateOnlyOffset(0)}`,
      createdAt: daysOffsetISO(-1, 14),
    },
    {
      id: 9,
      companyId: 1,
      type: 'calibracao_vencendo',
      severity: 'critical',
      title: 'NR-10 Vencida · Bruno César Oliveira',
      message: 'NR-10 Reciclagem Bienal vencida há 10 dia(s). Regularizar treinamento.',
      moduleLink: 'equipe',
      targetEntityId: 8,
      assetId: null,
      assetTag: 'TEC-006',
      assetName: 'Bruno César Oliveira',
      targetRoles: ['supervisor', 'gestor', 'pcm'],
      readByUserIds: [],
      dedupeKey: `calibracao_vencendo:cert:8:${dateOnlyOffset(-10)}`,
      createdAt: daysOffsetISO(-2, 11),
    },
    {
      id: 10,
      companyId: 1,
      type: 'nova_solicitacao',
      severity: 'info',
      title: 'Solicitação SS-0001 Aprovada → OS-0043',
      message: 'Solicitação para Prensa Comelz TP-400 convertida na OS-0043.',
      moduleLink: 'ordens_servico',
      targetEntityId: 43,
      assetId: 2,
      assetTag: 'COR-PRN-02',
      assetName: 'Prensa Hidráulica Ponte Móvel 25T',
      targetUserIds: [6],
      targetRoles: ['supervisor'],
      readByUserIds: [4, 6],
      createdAt: daysOffsetISO(-3, 10),
    },
    {
      id: 11,
      companyId: 1,
      type: 'planejada_proxima',
      severity: 'info',
      title: 'Preventiva PREV-010 · Histórico de Aviso (7 dias antes)',
      message: 'Termografia Elétrica Trimestral — Painéis Balancim e Corte.',
      moduleLink: 'preventivas',
      targetEntityId: 10,
      assetId: 3,
      assetTag: 'COR-BAL-03',
      assetName: 'Balancim Hidráulico 30T',
      targetRoles: ['pcm', 'supervisor', 'gestor'],
      readByUserIds: [1, 2, 3, 4],
      createdAt: daysOffsetISO(-45, 9), // demonstra retenção >= 90 dias no histórico!
    },
    {
      id: 12,
      companyId: 2,
      type: 'estoque_minimo',
      severity: 'warning',
      title: 'Estoque Mínimo CouroSul · CS-009',
      message: 'Notificação isolada da Empresa 2 (não deve aparecer para Calçados Brasil).',
      moduleLink: 'estoque',
      targetEntityId: null,
      assetId: null,
      assetTag: 'CS-009',
      assetName: 'Correia Empresa 2',
      targetRoles: ['almoxarife', 'gestor', 'admin'],
      readByUserIds: [],
      createdAt: daysOffsetISO(0, 9),
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 1,
      userId: 1,
      userName: 'Carlos Eduardo Mendes',
      entity: 'system',
      recordId: 1,
      action: 'create',
      summary: 'Carga inicial da planta Calçados Brasil Industrial (15 máquinas, 40 peças, 60 OS)',
      beforeData: null,
      afterData: { areas: 3, machines: 15, parts: 40, workOrders: 60 },
      createdAt: daysOffsetISO(-1),
    },
    {
      id: 2,
      userId: 4,
      userName: 'Marcos Vinícius Souza',
      entity: 'service_requests',
      recordId: 1,
      action: 'status',
      summary: 'Solicitação SS-0001 aprovada e convertida na OS-0043',
      beforeData: { status: 'em_analise' },
      afterData: { status: 'aprovada', workOrderId: 43 },
      createdAt: daysOffsetISO(-3, 10),
    },
  ];

  // ---------- DADOS ISOLADOS DA EMPRESA 2 (CouroSul Componentes) ----------
  const c2Areas: Area[] = [
    { id: 101, companyId: 2, code: 'CS-INJ', name: 'Injeção de Solados', description: 'Setor principal de solados CouroSul', deletedAt: null },
    { id: 102, companyId: 2, code: 'CS-UTI', name: 'Utilidades CouroSul', description: 'Casa de compressores e ar comprimido', deletedAt: null },
  ];
  const c2CostCenters: CostCenter[] = [
    { id: 101, companyId: 2, code: 'CS-CC01', name: 'CC Injeção CouroSul', areaId: 101, monthlyBudget: 15000, deletedAt: null },
    { id: 102, companyId: 2, code: 'CS-CC02', name: 'CC Utilidades CouroSul', areaId: 102, monthlyBudget: 8000, deletedAt: null },
  ];
  const c2Specialties: Specialty[] = [
    { id: 101, companyId: 2, code: 'MEC-CS', name: 'Mecânica Geral', deletedAt: null },
    { id: 102, companyId: 2, code: 'ELE-CS', name: 'Elétrica Predial/Industrial', deletedAt: null },
  ];
  const c2Assets: Asset[] = [
    {
      id: 301,
      companyId: 2,
      equipmentTypeId: 101, // Compressor
      parentId: null,
      areaId: 102,
      costCenterId: 102,
      responsibleId: 8,
      hierarchyLevel: 'maquina',
      tag: 'CS-CMP-01',
      name: 'Compressor Atlas Copco GA-22 — CouroSul',
      manufacturer: 'Atlas Copco',
      model: 'GA-22',
      serialNumber: 'CS-ATC-2022',
      year: 2022,
      location: 'Pavilhão 4 · Sala Utilidades',
      criticality: 'A',
      status: 'operando',
      operatingHours: 5120,
      acquisitionValue: 92000,
      technicalSpecs: { potencia_hp: 30, pressao_bar: 8, vazao_pcm: 112, tensao_v: '380V' },
      qrCodePayload: 'disponzo://asset/COUROSUL/CS-CMP-01',
      createdAt: daysOffsetISO(-20),
      deletedAt: null,
    },
    {
      id: 302,
      companyId: 2,
      equipmentTypeId: 102, // Prensa
      parentId: null,
      areaId: 101,
      costCenterId: 101,
      responsibleId: 8,
      hierarchyLevel: 'maquina',
      tag: 'CS-PRN-01',
      name: 'Prensa de Vulcanização CouroSul PV-30',
      manufacturer: 'Mecânica Sul',
      model: 'PV-30',
      serialNumber: 'CS-PV30-101',
      year: 2021,
      location: 'Pavilhão 4 · Baia 02',
      criticality: 'B',
      status: 'operando',
      operatingHours: 4300,
      acquisitionValue: 74000,
      technicalSpecs: { capacidade_ton: 30, pressao_hidraulica: 160, potencia_kw: 11, tensao_v: '380V' },
      qrCodePayload: 'disponzo://asset/COUROSUL/CS-PRN-01',
      createdAt: daysOffsetISO(-20),
      deletedAt: null,
    },
  ];
  const c2Techs: Technician[] = [
    {
      id: 101,
      companyId: 2,
      userId: 9,
      specialtyId: 101,
      name: 'Lucas Menezes',
      registrationCode: 'CS-TEC-01',
      shift: '1º Turno',
      hourlyCost: 68,
      skills: ['Compressores', 'Prensas Hidráulicas'],
      active: true,
      deletedAt: null,
    },
  ];
  const c2Parts: Part[] = [
    {
      id: 101,
      companyId: 2,
      code: 'CS-009',
      description: 'Filtro Separador Compressor GA-22',
      unit: 'UN',
      manufacturer: 'Atlas Copco',
      unitCost: 640,
      physicalLocation: 'ALX-CS-01',
      balance: 1,
      minStock: 2,
      maxStock: 6,
      reorderPoint: 3,
      abcClass: 'A',
      lastMovementAt: daysOffsetISO(-5),
      deletedAt: null,
    },
  ];
  const c2Plans: PreventivePlan[] = [
    {
      id: 201,
      companyId: 2,
      code: 'CS-PREV-001',
      assetId: 301,
      responsibleId: 101,
      teamName: 'Equipe CouroSul',
      title: 'Inspeção Semanal — Compressor Atlas Copco GA-22',
      routeType: 'inspecao',
      frequencyKind: 'semanal',
      frequencyType: 'dias',
      intervalValue: 7,
      leadDays: 2,
      estimatedHours: 1,
      firstExecutionAt: dateOnlyOffset(2),
      lastExecutionAt: dateOnlyOffset(-5),
      nextExecutionAt: dateOnlyOffset(2),
      rescheduleBase: 'programada',
      tasks: ['Drenar condensado do reservatório', 'Checar temperatura e nível de óleo'],
      plannedParts: [],
      active: true,
      deletedAt: null,
    },
    {
      id: 202,
      companyId: 2,
      code: 'CS-PREV-002',
      assetId: 301,
      responsibleId: 101,
      teamName: 'Equipe CouroSul',
      title: 'Preventiva Mensal — Filtro e Correias GA-22',
      routeType: 'preventiva',
      frequencyKind: 'mensal',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      estimatedHours: 2.5,
      firstExecutionAt: dateOnlyOffset(5),
      lastExecutionAt: dateOnlyOffset(-25),
      nextExecutionAt: dateOnlyOffset(5), // 3 dias após CS-PREV-001 -> agrupável!
      rescheduleBase: 'programada',
      tasks: ['Substituir filtro de ar primário', 'Limpar radiador de óleo', 'Checar temperatura e nível de óleo'],
      plannedParts: [{ partId: 101, partCode: 'CS-009', description: 'Filtro Separador Compressor GA-22', quantity: 1 }],
      active: true,
      deletedAt: null,
    },
  ];
  const c2Orders: WorkOrder[] = [
    {
      id: 201,
      companyId: 2,
      code: 'CS-OS-0001',
      assetId: 302,
      requestId: null,
      requesterId: 8,
      responsibleId: 101,
      specialtyId: 101,
      orderType: 'preventiva',
      priority: 'media',
      status: 'planejada',
      description: 'Revisão de vedação da Prensa PV-30 CouroSul',
      teamName: 'Equipe CouroSul',
      dueDate: daysOffsetISO(6, 16),
      estimatedHours: 3,
      actualHours: 0,
      downtimeHours: 0,
      symptom: '',
      failureMode: '',
      rootCause: '',
      actionTaken: '',
      laborCost: 0,
      partsCost: 0,
      thirdPartyCost: 0,
      totalCost: 0,
      openedAt: daysOffsetISO(-2, 9),
      completedAt: null,
      deletedAt: null,
    },
  ];

  // Dados isolados da Empresa 3 — MetalNova Estamparia (Inadimplente)
  const c3Areas: Area[] = [
    { id: 201, companyId: 3, code: 'MN-EST', name: 'Estamparia Pesada MetalNova', description: 'Setor de prensas excêntricas e corte de chapas', deletedAt: null },
  ];
  const c3CostCenters: CostCenter[] = [
    { id: 201, companyId: 3, code: 'MN-CC01', name: 'CC Estamparia MetalNova', areaId: 201, monthlyBudget: 11000, deletedAt: null },
  ];
  const c3Specialties: Specialty[] = [
    { id: 201, companyId: 3, code: 'MEC-MN', name: 'Mecânica de Prensas', deletedAt: null },
  ];
  const c3Assets: Asset[] = [
    {
      id: 401,
      companyId: 3,
      equipmentTypeId: 202, // Prensa
      parentId: null,
      areaId: 201,
      costCenterId: 201,
      responsibleId: 10,
      hierarchyLevel: 'maquina',
      tag: 'MN-PRN-01',
      name: 'Prensa Excêntrica 80T — MetalNova',
      manufacturer: 'Jundiaí',
      model: 'PE-80',
      serialNumber: 'MN-JND-2019',
      year: 2019,
      location: 'Galpão Joinville · Baia 01',
      criticality: 'A',
      status: 'operando',
      operatingHours: 11400,
      acquisitionValue: 185000,
      technicalSpecs: { capacidade_ton: 80, pressao_hidraulica: 140, potencia_kw: 22, tensao_v: '380V' },
      qrCodePayload: 'disponzo://asset/METALNOVA/MN-PRN-01',
      createdAt: daysOffsetISO(-120),
      deletedAt: null,
    },
    {
      id: 402,
      companyId: 3,
      equipmentTypeId: 201, // Compressor
      parentId: null,
      areaId: 201,
      costCenterId: 201,
      responsibleId: 10,
      hierarchyLevel: 'maquina',
      tag: 'MN-CMP-01',
      name: 'Compressor Pistão Schulz MSV-20 — MetalNova',
      manufacturer: 'Schulz',
      model: 'MSV-20',
      serialNumber: 'MN-SCH-2021',
      year: 2021,
      location: 'Galpão Joinville · Utilidades',
      criticality: 'B',
      status: 'em_manutencao',
      operatingHours: 6820,
      acquisitionValue: 28000,
      technicalSpecs: { potencia_hp: 20, pressao_bar: 12, vazao_pcm: 80, tensao_v: '220V' },
      qrCodePayload: 'disponzo://asset/METALNOVA/MN-CMP-01',
      createdAt: daysOffsetISO(-120),
      deletedAt: null,
    },
  ];
  const c3Techs: Technician[] = [
    {
      id: 201,
      companyId: 3,
      userId: 11,
      specialtyId: 201,
      name: 'Diego Martins',
      registrationCode: 'MN-TEC-01',
      shift: '1º Turno',
      hourlyCost: 62,
      skills: ['Prensas Excêntricas', 'Embreagem Pneumática'],
      active: true,
      deletedAt: null,
    },
  ];
  const c3Parts: Part[] = [
    {
      id: 201,
      companyId: 3,
      code: 'MN-001',
      description: 'Kit Vedação Embreagem Prensa PE-80',
      unit: 'JG',
      manufacturer: 'Jundiaí',
      unitCost: 480,
      physicalLocation: 'ALX-MN-01',
      balance: 1,
      minStock: 2,
      maxStock: 5,
      reorderPoint: 2,
      abcClass: 'A',
      lastMovementAt: daysOffsetISO(-15),
      deletedAt: null,
    },
  ];
  const c3Plans: PreventivePlan[] = [
    {
      id: 301,
      companyId: 3,
      code: 'MN-PREV-001',
      assetId: 401,
      responsibleId: 201,
      teamName: 'Equipe MetalNova',
      title: 'Preventiva Mensal — Prensa Excêntrica PE-80',
      routeType: 'preventiva',
      frequencyKind: 'mensal',
      frequencyType: 'dias',
      intervalValue: 30,
      leadDays: 5,
      estimatedHours: 3,
      firstExecutionAt: dateOnlyOffset(3),
      lastExecutionAt: dateOnlyOffset(-27),
      nextExecutionAt: dateOnlyOffset(3),
      rescheduleBase: 'programada',
      tasks: ['Testar freio e cortina de luz NR-12', 'Inspecionar biela e lubrificação'],
      plannedParts: [],
      active: true,
      deletedAt: null,
    },
  ];
  const c3Orders: WorkOrder[] = [
    {
      id: 301,
      companyId: 3,
      code: 'MN-OS-0001',
      assetId: 402,
      requestId: null,
      requesterId: 10,
      responsibleId: 201,
      specialtyId: 201,
      orderType: 'corretiva_emergencial',
      priority: 'emergencial',
      status: 'em_execucao',
      description: 'Queda de pressão na válvula de retenção do compressor MSV-20 MetalNova',
      teamName: 'Equipe MetalNova',
      dueDate: daysOffsetISO(1, 16),
      estimatedHours: 2.5,
      actualHours: 0,
      downtimeHours: 3,
      symptom: 'Perda de pressão',
      failureMode: 'Vazamento / Perda de Pressão Hidráulica',
      rootCause: '',
      actionTaken: '',
      laborCost: 0,
      partsCost: 0,
      thirdPartyCost: 0,
      totalCost: 0,
      openedAt: daysOffsetISO(-1, 8),
      completedAt: null,
      deletedAt: null,
    },
  ];

  // Faturas dos últimos 12 meses (Calçados Brasil) e últimos 3 meses (CouroSul & MetalNova)
  const invoices: Invoice[] = [];
  let invId = 1;
  // Calçados Brasil — 12 meses em dia (R$ 1.790/mês)
  for (let mOffset = 11; mOffset >= 0; mOffset--) {
    const { ym } = monthOffset(mOffset);
    const due = `${ym}-10`;
    const isCurrentUnpaid = false;
    invoices.push({
      id: invId++,
      companyId: 1,
      companyName: 'Calçados Brasil',
      planId: 3,
      planName: 'Enterprise',
      referenceMonth: ym,
      amount: 1790,
      paidAmount: isCurrentUnpaid ? 0 : 1790,
      dueDate: due,
      paidAt: isCurrentUnpaid ? null : `${ym}-08`,
      paymentMethod: isCurrentUnpaid ? null : mOffset % 2 === 0 ? 'pix' : 'boleto',
      status: isCurrentUnpaid ? 'pendente' : 'paga',
      notes: mOffset === 0 ? 'Pagamento confirmado via Pix.' : 'Mensalidade quitada em dia.',
      createdAt: `${ym}-01T09:00:00Z`,
      deletedAt: null,
    });
  }
  // CouroSul — últimos 3 meses (em teste agora, 2 faturas anteriores de implantação/teste + atual pendente)
  invoices.push(
    {
      id: invId++,
      companyId: 2,
      companyName: 'CouroSul Componentes',
      planId: 2,
      planName: 'Profissional',
      referenceMonth: monthOffset(2).ym,
      amount: 890,
      paidAmount: 890,
      dueDate: monthOffset(2).date(15),
      paidAt: monthOffset(2).date(15),
      paymentMethod: 'cartao',
      status: 'paga',
      notes: 'Pacote de onboarding inicial.',
      createdAt: `${monthOffset(2).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
    {
      id: invId++,
      companyId: 2,
      companyName: 'CouroSul Componentes',
      planId: 2,
      planName: 'Profissional',
      referenceMonth: monthOffset(1).ym,
      amount: 890,
      paidAmount: 890,
      dueDate: monthOffset(1).date(15),
      paidAt: monthOffset(1).date(15),
      paymentMethod: 'transferencia',
      status: 'paga',
      notes: 'Mensalidade de implantação quitada.',
      createdAt: `${monthOffset(1).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
    {
      id: invId++,
      companyId: 2,
      companyName: 'CouroSul Componentes',
      planId: 2,
      planName: 'Profissional',
      referenceMonth: monthOffset(0).ym,
      amount: 890,
      paidAmount: 0,
      dueDate: dateOnlyOffset(4),
      paidAt: null,
      paymentMethod: null,
      status: 'pendente',
      notes: 'Fatura do primeiro ciclo após período gratuito.',
      createdAt: `${monthOffset(0).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
  );
  // MetalNova — últimos 3 meses (Out paga, Nov paga, Dez vencida há 12 dias -> inadimplente!)
  invoices.push(
    {
      id: invId++,
      companyId: 3,
      companyName: 'MetalNova Estamparia',
      planId: 1,
      planName: 'Básico',
      referenceMonth: monthOffset(2).ym,
      amount: 390,
      paidAmount: 390,
      dueDate: monthOffset(2).date(5),
      paidAt: monthOffset(2).date(5),
      paymentMethod: 'boleto',
      status: 'paga',
      notes: 'Pago via boleto bancário.',
      createdAt: `${monthOffset(2).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
    {
      id: invId++,
      companyId: 3,
      companyName: 'MetalNova Estamparia',
      planId: 1,
      planName: 'Básico',
      referenceMonth: monthOffset(1).ym,
      amount: 390,
      paidAmount: 390,
      dueDate: monthOffset(1).date(5),
      paidAt: monthOffset(1).date(6),
      paymentMethod: 'pix',
      status: 'paga',
      notes: 'Pago via Pix.',
      createdAt: `${monthOffset(1).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
    {
      id: invId++,
      companyId: 3,
      companyName: 'MetalNova Estamparia',
      planId: 1,
      planName: 'Básico',
      referenceMonth: monthOffset(0).ym,
      amount: 390,
      paidAmount: 0,
      dueDate: dateOnlyOffset(-12), // vencida há 12 dias -> inadimplente
      paidAt: null,
      paymentMethod: null,
      status: 'vencida',
      notes: 'Fatura em aberto — aguardando regularização.',
      createdAt: `${monthOffset(0).date(1)}T12:00:00Z`,
      deletedAt: null,
    },
  );

  // Adicionar notificação inicial de nova empresa cadastrada para o Dono
  notifications.unshift({
    id: 9001,
    companyId: 0,
    type: 'nova_empresa',
    severity: 'info',
    title: 'Nova empresa cadastrada · CouroSul Componentes',
    message: 'CouroSul Componentes iniciou período de teste gratuito no plano Profissional (R$ 890,00/mês).',
    moduleLink: 'empresas',
    targetEntityId: 2,
    assetTag: 'CouroSul Componentes',
    assetName: 'Profissional',
    superAdminOnly: true,
    readByUserIds: [],
    dedupeKey: 'owner:nova_empresa:2',
    createdAt: daysOffsetISO(-10, 14),
  });

  // Vincular companyId e tipos de equipamento nos registros da Empresa 1
  const typeByTagPrefix = (tag: string): number | null => {
    if (tag.includes('PRN') || tag.includes('BAL')) return 2; // Prensa
    if (tag.includes('MAQ') || tag.includes('CHF')) return 3; // Máquina de Costura
    if (tag.includes('EST')) return 4; // Esteira
    if (tag.includes('CMP')) return 1; // Compressor
    return null;
  };

  for (const a of areas) a.companyId = 1;
  for (const cc of costCenters) cc.companyId = 1;
  for (const sp of specialties) sp.companyId = 1;
  for (const ft of failureTypes) ft.companyId = 1;
  for (const fc of failureCauses) fc.companyId = 1;
  for (const ast of assets) {
    ast.companyId = 1;
    if (ast.hierarchyLevel === 'maquina') {
      ast.equipmentTypeId = typeByTagPrefix(ast.tag);
      if (ast.equipmentTypeId === 1) {
        ast.technicalSpecs = { potencia_hp: ast.tag.includes('01') ? 40 : 30, pressao_bar: 8, vazao_pcm: ast.tag.includes('01') ? 168 : 118, tensao_v: '380V' };
      } else if (ast.equipmentTypeId === 2) {
        ast.technicalSpecs = { capacidade_ton: ast.tag.includes('02') ? 40 : 25, pressao_hidraulica: 180, potencia_kw: 15, tensao_v: '380V' };
      } else if (ast.equipmentTypeId === 4) {
        ast.technicalSpecs = { comprimento_m: ast.tag.includes('MON') ? 32 : 18, largura_mm: 600, potencia_cv: 3, velocidade_max: 12 };
      } else if (ast.equipmentTypeId === 3) {
        ast.technicalSpecs = { velocidade_ppm: 3000, tensao_v: '220V', tipo_motor: 'Direct-Drive' };
      }
    }
  }
  for (const d of assetDocuments) d.companyId = 1;
  for (const asp of assetSpareParts) asp.companyId = 1;
  for (const t of technicians) t.companyId = 1;
  for (const c of technicianCertifications) c.companyId = 1;
  for (const o of onCallSchedules) o.companyId = 1;
  for (const r of serviceRequests) r.companyId = 1;
  for (const w of workOrders) w.companyId = 1;
  for (const ch of workOrderChecklistItems) ch.companyId = 1;
  for (const lb of workOrderLaborLogs) lb.companyId = 1;
  for (const pt of parts) pt.companyId = 1;
  for (const sm of stockMovements) sm.companyId = 1;
  for (const pr of partReservations) pr.companyId = 1;
  for (const s of suppliers) s.companyId = 1;
  for (const p of purchaseRequests) p.companyId = 1;
  for (const fa of failureAnalyses) fa.companyId = 1;
  for (const tag of tpmTags) tag.companyId = 1;
  for (const rt of tpmAutonomousRoutines) rt.companyId = 1;
  for (const op of tpmOpls) op.companyId = 1;

  for (const p of preventivePlans) {
    p.companyId = 1;
    p.frequencyKind = inferFrequencyKind(p);
    p.estimatedHours = p.id === 6 ? 1.5 : p.id === 11 ? 3 : p.id === 9 ? 4 : 2;
    p.firstExecutionAt = p.lastExecutionAt || p.nextExecutionAt;
    p.rescheduleBase = 'programada';
    p.teamName = p.responsibleId === 6 || p.responsibleId === 8 ? 'Equipe Elétrica' : 'Equipe Mecânica';
    p.plannedParts =
      p.id === 6
        ? [{ partId: 38, partCode: 'PEC-038', description: 'Graxa Industrial Lítio EP-2 (Cartucho 400g)', quantity: 1 }]
        : p.id === 11
          ? [
              { partId: 7, partCode: 'PEC-007', description: 'Rolamento Rígido de Esferas 6205-2RS', quantity: 2 },
              { partId: 38, partCode: 'PEC-038', description: 'Graxa Industrial Lítio EP-2 (Cartucho 400g)', quantity: 1 },
            ]
          : p.id === 9
            ? [
                { partId: 12, partCode: 'PEC-012', description: 'Óleo Sintético para Compressor Rotor 20L', quantity: 1 },
                { partId: 13, partCode: 'PEC-013', description: 'Filtro Separador de Óleo Compressor GA-30', quantity: 1 },
              ]
            : p.id === 1
              ? [{ partId: 11, partCode: 'PEC-011', description: 'Óleo Hidráulico Mineral ISO VG 68 (Balde 20L)', quantity: 1 }]
              : [];
  }

  // Preventiva semanal no Compressor UTI-CMP-01 (id 14) próxima da PREV-009 (agrupamento!)
  preventivePlans.push({
    id: 12,
    companyId: 1,
    code: 'PREV-012',
    assetId: 14,
    responsibleId: 5,
    teamName: 'Equipe Mecânica',
    title: 'Inspeção Semanal de Drenagem e Temperatura — Atlas Copco GA-30',
    routeType: 'inspecao',
    frequencyKind: 'semanal',
    frequencyType: 'dias',
    intervalValue: 7,
    leadDays: 2,
    estimatedHours: 1,
    firstExecutionAt: dateOnlyOffset(8),
    lastExecutionAt: dateOnlyOffset(1),
    nextExecutionAt: dateOnlyOffset(8), // 2 dias antes da PREV-009
    rescheduleBase: 'programada',
    tasks: [
      'Testar purgador eletrônico e drenar condensado',
      'Verificar temperatura de descarga e diferencial do filtro de ar',
      'Inspecionar trocador radiador e válvula termostática',
    ],
    plannedParts: [],
    active: true,
    deletedAt: null,
  });

  const state: DatabaseState = {
    platformSettings,
    subscriptionPlans,
    companies,
    invoices,
    passwordInviteTokens: [] as PasswordInviteToken[],
    profiles,
    users,
    areas: [...areas, ...c2Areas, ...c3Areas],
    costCenters: [...costCenters, ...c2CostCenters, ...c3CostCenters],
    specialties: [...specialties, ...c2Specialties, ...c3Specialties],
    failureTypes,
    failureCauses,
    equipmentTypes,
    assets: [...assets, ...c2Assets, ...c3Assets],
    assetDocuments,
    assetSpareParts,
    technicians: [...technicians, ...c2Techs, ...c3Techs],
    technicianCertifications,
    onCallSchedules,
    serviceRequests,
    workOrders: [...workOrders, ...c2Orders, ...c3Orders],
    workOrderChecklistItems,
    workOrderLaborLogs,
    parts: [...parts, ...c2Parts, ...c3Parts],
    stockMovements,
    partReservations,
    preventivePlans: [...preventivePlans, ...c2Plans, ...c3Plans],
    preventiveMergeHistory: [] as PreventiveMergeHistoryItem[],
    dismissedMergePairs: [] as DismissedMergePair[],
    learningSuggestions: [],
    companyUnits: [
      { id: 1, companyId: 1, code: 'MATRIZ', name: 'Matriz — Franca', city: 'Franca', active: true, deletedAt: null },
      { id: 2, companyId: 1, code: 'FILIAL', name: 'Filial — Produção', city: 'Franca', active: true, deletedAt: null },
      { id: 3, companyId: 2, code: 'MATRIZ', name: 'Matriz — Novo Hamburgo', city: 'Novo Hamburgo', active: true, deletedAt: null },
      { id: 4, companyId: 3, code: 'MATRIZ', name: 'Matriz — Joinville', city: 'Joinville', active: true, deletedAt: null },
    ],
    instruments: [
      { id: 1, companyId: 1, code: 'INST-001', name: 'Torquímetro digital', calibrationDueAt: dateOnlyOffset(45), lastCalibrationAt: dateOnlyOffset(-320), active: true, deletedAt: null },
      { id: 2, companyId: 1, code: 'INST-002', name: 'Multímetro CAT III', calibrationDueAt: dateOnlyOffset(-5), lastCalibrationAt: dateOnlyOffset(-370), active: true, deletedAt: null },
    ],
    serviceContracts: [
      { id: 1, companyId: 1, supplierId: null, supplierName: 'Assistência Técnica Exemplo', title: 'Manutenção externa de compressores', slaHours: 24, startsAt: dateOnlyOffset(-90), endsAt: dateOnlyOffset(275), active: true, deletedAt: null },
    ],
    externalCalls: [],
    apiKeys: [], webhookEndpoints: [], webhookDeliveries: [], offlineReceipts: [],
    suppliers,
    purchaseRequests,
    failureAnalyses,
    tpmTags,
    tpmAutonomousRoutines,
    tpmOpls,
    notifications,
    auditLogs: auditLogs.map((al) => ({ ...al, companyId: 1 })),
    adminClaimed: false,
  };

  syncInvoicesAndOverdueStatus(state, new Date());
  syncAutomaticNotifications(state, new Date());
  return state;
}

let cachedDb: DatabaseState | null = null;

function normalizeDbState(db: DatabaseState): DatabaseState {
  if (!db.platformSettings) {
    db.platformSettings = {
      overdueDaysToBlock: 5,
      trialEndingAlertDays: 5,
      invoiceDueAlertDays: 5,
    };
  }
  if (!Array.isArray(db.subscriptionPlans) || db.subscriptionPlans.length === 0) {
    db.subscriptionPlans = buildDefaultSubscriptionPlans();
  }
  if (!Array.isArray(db.companies)) db.companies = [];
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.passwordInviteTokens)) db.passwordInviteTokens = [];
  if (!Array.isArray(db.equipmentTypes)) {
    db.equipmentTypes = [];
  }
  if (!Array.isArray(db.preventiveMergeHistory)) db.preventiveMergeHistory = [];
  if (!Array.isArray(db.dismissedMergePairs)) db.dismissedMergePairs = [];
  if (!Array.isArray(db.learningSuggestions)) db.learningSuggestions = [];
  if (!Array.isArray(db.companyUnits)) db.companyUnits = [];
  if (!Array.isArray(db.instruments)) db.instruments = [];
  if (!Array.isArray(db.serviceContracts)) db.serviceContracts = [];
  if (!Array.isArray(db.externalCalls)) db.externalCalls = [];
  if (!Array.isArray(db.apiKeys)) db.apiKeys = [];
  if (!Array.isArray(db.webhookEndpoints)) db.webhookEndpoints = [];
  if (!Array.isArray(db.webhookDeliveries)) db.webhookDeliveries = [];
  if (!Array.isArray(db.offlineReceipts)) db.offlineReceipts = [];
  for (const c of db.companies) {
    if (!c.accessCode) c.accessCode = c.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || `EMPRESA${c.id}`;
    if (!c.operatorBlocks) c.operatorBlocks = {};
  }
  for (const u of db.users) {
    if (!u.username) u.username = u.email.split('@')[0];
    if (!u.featurePermissions) u.featurePermissions = {};
    if (!Array.isArray(u.unitIds)) u.unitIds = [];
  }

  for (const c of db.companies) {
    const plan = db.subscriptionPlans.find((p) => p.id === c.planId);
    if (!c.razaoSocial) c.razaoSocial = c.name;
    if (!c.address) c.address = '';
    if (!c.city) c.city = '';
    if (!c.state) c.state = '';
    if (!c.phone) c.phone = '';
    if (!c.email) c.email = '';
    if (!c.responsibleName) c.responsibleName = '';
    if (!c.logoUrl) c.logoUrl = '';
    if (!c.primaryColor) c.primaryColor = '#2563EB';
    if (!c.status) c.status = c.active ? 'ativa' : 'suspensa';
    if (!c.planId) c.planId = 3;
    if (c.monthlyValue === undefined) c.monthlyValue = plan?.monthlyPrice ?? 890;
    if (!c.billingDueDay) c.billingDueDay = 10;
    if (c.trialDays === undefined) c.trialDays = 0;
    if (!c.subscriptionStartedAt) c.subscriptionStartedAt = dateOnlyOffset(-30);
    if (!c.paymentStatus) c.paymentStatus = 'em_dia';
    if (c.onboardingCompleted === undefined) c.onboardingCompleted = true;
    if (c.learningEnabled === undefined) c.learningEnabled = false;
    if (!c.onboardingStep) c.onboardingStep = 5;
    if (!c.createdAt) c.createdAt = daysOffsetISO(-30);
  }

  const defaultProfiles = buildDefaultProfiles();
  if (!db.profiles.some((p) => p.slug === 'super_admin')) {
    const sa = defaultProfiles.find((p) => p.slug === 'super_admin');
    if (sa) db.profiles.push(sa);
  }
  for (const p of db.profiles) {
    const ref = defaultProfiles.find((dp) => dp.slug === p.slug);
    if (!p.permissions.notificacoes) {
      p.permissions.notificacoes = ref?.permissions.notificacoes || makePerm(true, p.slug === 'admin', true, false, false);
    }
  }
  for (const u of db.users) {
    if (u.companyId === undefined) u.companyId = u.isSuperAdmin ? 0 : Number.NaN;
    if (!u.notificationPreferences) {
      u.notificationPreferences = defaultNotificationPreferences();
    }
  }
  for (const p of db.preventivePlans) {
    if (!p.frequencyKind) p.frequencyKind = inferFrequencyKind(p);
    if (!p.rescheduleBase) p.rescheduleBase = 'programada';
    if (!p.estimatedHours) p.estimatedHours = 2;
    if (!p.plannedParts) p.plannedParts = [];
  }
  return db;
}

let pool: PoolLike | null = null;
let persistQueue: Promise<void> = Promise.resolve();
let persistError: Error | null = null;

export interface InitDbOptions {
  databaseUrl?: string;
  demoMode?: boolean;
  /** Test-only injection (e.g. PGlite). Production uses DATABASE_URL + pg. */
  pool?: PoolLike;
  seedIfEmpty?: boolean;
}

export function buildMinimalDatabase(): DatabaseState {
  const empty = <T,>(): T[] => [];
  return {
    platformSettings: { overdueDaysToBlock: 5, trialEndingAlertDays: 5, invoiceDueAlertDays: 5 },
    subscriptionPlans: buildDefaultSubscriptionPlans(),
    companies: empty(),
    invoices: empty(),
    passwordInviteTokens: empty(),
    profiles: buildDefaultProfiles(),
    users: [{
      id: 99,
      companyId: 0,
      profileId: 8,
      isSuperAdmin: true,
      name: 'Dono do Sistema',
      email: 'dono@disponzo.com.br',
      passwordHash: '',
      department: 'Diretoria Disponzo SaaS',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: new Date().toISOString(),
      deletedAt: null,
    }],
    areas: empty(), costCenters: empty(), specialties: empty(), failureTypes: empty(),
    failureCauses: empty(), equipmentTypes: empty(), assets: empty(), assetDocuments: empty(),
    assetSpareParts: empty(), technicians: empty(), technicianCertifications: empty(),
    onCallSchedules: empty(), serviceRequests: empty(), workOrders: empty(),
    workOrderChecklistItems: empty(), workOrderLaborLogs: empty(), parts: empty(),
    stockMovements: empty(), partReservations: empty(), preventivePlans: empty(),
    preventiveMergeHistory: empty(), dismissedMergePairs: empty(), suppliers: empty(),
    purchaseRequests: empty(), failureAnalyses: empty(), tpmTags: empty(),
    tpmAutonomousRoutines: empty(), tpmOpls: empty(), notifications: empty(), auditLogs: empty(),
    learningSuggestions: empty(), companyUnits: empty(), instruments: empty(),
    serviceContracts: empty(), externalCalls: empty(), apiKeys: empty(), webhookEndpoints: empty(), webhookDeliveries: empty(), offlineReceipts: empty(),
    adminClaimed: false,
  };
}

async function withClient<T>(fn: (client: Queryable) => Promise<T>): Promise<T> {
  if (!pool) throw new Error('Banco de dados não inicializado. Chame initDb() antes de usar a API.');
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release?.();
  }
}

export async function initDb(options: InitDbOptions = {}): Promise<DatabaseState> {
  if (cachedDb && pool) return cachedDb;
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL?.trim();
  if (!options.pool && !databaseUrl) {
    throw new Error(
      'DATABASE_URL não configurada. Configure a URL do PostgreSQL (ex.: Supabase) antes de iniciar o Disponzo; o arquivo JSON local não é mais usado.',
    );
  }
  pool = options.pool ?? createPool(databaseUrl!);
  await withClient((client) => runMigrations(client));
  const loaded = await withClient((client) => loadState(client));
  if (loaded) {
    cachedDb = normalizeDbState(loaded);
    validateTenantState(cachedDb);
    return cachedDb;
  }
  const demo = options.demoMode ?? isDemoMode();
  cachedDb = demo || options.seedIfEmpty ? buildSeedDatabase() : buildMinimalDatabase();
  validateTenantState(cachedDb);
  saveDb();
  await flushDb();
  return cachedDb;
}

/** Manual demo seed: replaces current state only when explicitly called by script. */
export async function seedDemoDatabase(options: InitDbOptions = {}): Promise<void> {
  await initDb({ ...options, demoMode: false, seedIfEmpty: false });
  cachedDb = buildSeedDatabase();
  validateTenantState(cachedDb);
  saveDb();
  await flushDb();
}

export function getDb(): DatabaseState {
  if (!cachedDb) {
    throw new Error('Banco de dados não inicializado. Chame initDb() antes de usar a API.');
  }
  return cachedDb;
}

/** Test helper: inject an in-memory state without PostgreSQL. */
export function setDbForTests(state: DatabaseState | null): void {
  cachedDb = state;
  persistError = null;
  persistQueue = Promise.resolve();
}

export function saveDb(): void {
  if (!cachedDb) return;
  if (!pool) return; // unit tests may inject state without a database
  const snapshot = structuredClone(cachedDb);
  persistQueue = persistQueue
    .then(() => withClient((client) => persistState(client, snapshot)))
    .then(() => { persistError = null; })
    .catch((error: unknown) => {
      persistError = error instanceof Error ? error : new Error(String(error));
      console.error('Erro ao persistir no PostgreSQL:', persistError);
    });
}

export async function flushDb(): Promise<void> {
  await persistQueue;
  if (persistError) throw persistError;
}

export async function closeDb(): Promise<void> {
  await flushDb().catch(() => undefined);
  await pool?.end();
  pool = null;
  cachedDb = null;
}

export function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
}

export function appendAudit(
  user: { id: number; name: string; companyId?: number } | null,
  entity: string,
  recordId: number,
  action: AuditLog['action'],
  summary: string,
  beforeData: unknown = null,
  afterData: unknown = null,
  companyIdOverride?: number,
  viaOwnerAccess = false,
): void {
  const db = getDb();
  db.auditLogs.unshift({
    id: nextId(db.auditLogs),
    companyId: companyIdOverride ?? user?.companyId ?? 0,
    userId: user?.id ?? null,
    userName: user?.name ?? 'Sistema',
    entity,
    recordId,
    action,
    summary,
    ...(viaOwnerAccess ? { viaOwnerAccess: true } : {}),
    beforeData,
    afterData,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs.length = 500;
  }
}
