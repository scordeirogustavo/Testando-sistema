import type { FeatureKey, Profile, ProfileSlug, User, WorkOrder } from './types.ts';

export const FEATURE_CATALOG: Array<{ key: FeatureKey; label: string; mechanicOnly?: boolean }> = [
  { key: 'agenda', label: 'Ver Agenda' },
  { key: 'planejadas', label: 'Ver Planejadas' },
  { key: 'criar_planejadas', label: 'Criar/editar planejadas' },
  { key: 'criar_os', label: 'Criar OS' },
  { key: 'atribuir_responsavel', label: 'Atribuir responsável' },
  { key: 'reagendar', label: 'Reagendar manutenção' },
  { key: 'executar_servico', label: 'Iniciar/finalizar serviço', mechanicOnly: true },
  { key: 'checklist', label: 'Marcar checklist', mechanicOnly: true },
  { key: 'parecer_tecnico', label: 'Dar parecer técnico', mechanicOnly: true },
  { key: 'estoque', label: 'Ver estoque' },
  { key: 'baixar_pecas', label: 'Baixar peças' },
  { key: 'compras', label: 'Ver compras' },
  { key: 'aprovar_compras', label: 'Aprovar compras' },
  { key: 'indicadores', label: 'Ver indicadores' },
  { key: 'equipamentos', label: 'Gerenciar equipamentos' },
  { key: 'gerenciar_usuarios', label: 'Gerenciar usuários' },
  { key: 'relatorios', label: 'Relatórios' },
  { key: 'painel_tv', label: 'Painel de TV' },
  { key: 'auditoria', label: 'Auditoria' },
  { key: 'importar_exportar', label: 'Importar/exportar' },
];

const ALL = FEATURE_CATALOG.map((f) => f.key);
const EXECUTION: FeatureKey[] = ['executar_servico', 'checklist', 'parecer_tecnico'];

export function baseFeaturesForProfile(slug: ProfileSlug): Record<FeatureKey, boolean> {
  const base = Object.fromEntries(ALL.map((k) => [k, false])) as Record<FeatureKey, boolean>;
  const grant = (...keys: FeatureKey[]) => keys.forEach((k) => { base[k] = true; });
  switch (slug) {
    case 'super_admin':
      grant(...ALL);
      break;
    case 'admin':
      grant(...ALL.filter((k) => !EXECUTION.includes(k)));
      break;
    case 'gestor':
    case 'supervisor':
      grant('agenda', 'planejadas', 'criar_planejadas', 'criar_os', 'atribuir_responsavel', 'reagendar',
        'estoque', 'compras', 'aprovar_compras', 'indicadores', 'equipamentos', 'relatorios', 'painel_tv', 'auditoria', 'importar_exportar');
      break;
    case 'pcm':
      grant('agenda', 'planejadas', 'criar_planejadas', 'criar_os', 'atribuir_responsavel', 'reagendar',
        'estoque', 'indicadores', 'equipamentos', 'relatorios', 'painel_tv', 'importar_exportar');
      break;
    case 'tecnico':
      grant('agenda', 'planejadas', 'executar_servico', 'checklist', 'parecer_tecnico', 'estoque', 'baixar_pecas');
      break;
    case 'almoxarife':
      grant('agenda', 'estoque', 'baixar_pecas', 'compras');
      break;
    case 'operador':
    default:
      grant('agenda');
      break;
  }
  return base;
}

/** Permissões efetivas: base do perfil + ajustes individuais da pessoa. Dono: tudo. */
export function effectiveFeatures(user: User, profile: Profile): Record<FeatureKey, boolean> {
  if (user.isSuperAdmin || profile.slug === 'super_admin') {
    return Object.fromEntries(ALL.map((k) => [k, true])) as Record<FeatureKey, boolean>;
  }
  const result = baseFeaturesForProfile(profile.slug);
  for (const [key, value] of Object.entries(user.featurePermissions ?? {})) {
    if (typeof value === 'boolean' && key in result) result[key as FeatureKey] = value;
  }
  // Trava inegociável: execução/checklist/parecer só para mecânico/técnico.
  if (profile.slug !== 'tecnico') EXECUTION.forEach((k) => { result[k] = false; });
  return result;
}

export function hasFeature(user: User, profile: Profile, key: FeatureKey): boolean {
  return effectiveFeatures(user, profile)[key] === true;
}

export function isMechanicProfile(slug: ProfileSlug): boolean {
  return slug === 'tecnico';
}

/** Tempo líquido de execução em horas, descontando pausas. */
export function executionHours(wo: WorkOrder, now = new Date()): number {
  if (!wo.executionStartedAt) return 0;
  const start = new Date(wo.executionStartedAt).getTime();
  const end = wo.executionFinishedAt ? new Date(wo.executionFinishedAt).getTime() : now.getTime();
  let pausedMs = 0;
  for (const pause of wo.executionPauses ?? []) {
    const pStart = new Date(pause.pausedAt).getTime();
    const pEnd = pause.resumedAt ? new Date(pause.resumedAt).getTime() : Math.min(end, now.getTime());
    pausedMs += Math.max(0, Math.min(pEnd, end) - Math.max(pStart, start));
  }
  return Math.max(0, Math.round(((end - start - pausedMs) / 3600000) * 100) / 100);
}

export function normalizeCompanyCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const FAILURE_CODES = [
  'rolamento', 'correia', 'vazamento', 'eletrico', 'pneumatico', 'lubrificacao', 'desgaste', 'outro',
] as const;

export const OPERATOR_BLOCKS = [
  { key: 'proximos7dias', label: 'Próximos 7 dias' },
  { key: 'criticosParados', label: 'Equipamentos críticos parados' },
  { key: 'estoqueBaixo', label: 'Estoque baixo de peças' },
  { key: 'recado', label: 'Recado do administrador' },
  { key: 'metaSemana', label: 'Meta da semana' },
  { key: 'resumoConcluidos', label: 'Resumo de concluídos' },
  { key: 'atalhoSolicitacoes', label: 'Atalho para Solicitações' },
  { key: 'atalhoEquipamentos', label: 'Atalho para Equipamentos' },
] as const;
