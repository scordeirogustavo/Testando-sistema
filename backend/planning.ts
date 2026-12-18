import type {
  Asset,
  DismissedMergePair,
  PlannedPartItem,
  PreventiveFrequencyKind,
  PreventivePlan,
} from './types.ts';

export const FREQUENCY_KIND_LABELS: Record<PreventiveFrequencyKind, string> = {
  diaria: 'Diária',
  semanal: 'Semanal',
  quinzenal: 'Quinzenal',
  mensal: 'Mensal',
  bimestral: 'Bimestral',
  trimestral: 'Trimestral',
  semestral: 'Semestral',
  anual: 'Anual',
  horas: 'Por Horas',
};

export function inferFrequencyKind(plan: Pick<PreventivePlan, 'frequencyKind' | 'frequencyType' | 'intervalValue'>): PreventiveFrequencyKind {
  if (plan.frequencyKind) return plan.frequencyKind;
  if (plan.frequencyType === 'horas') return 'horas';
  const d = Number(plan.intervalValue || 30);
  if (d <= 1) return 'diaria';
  if (d <= 8) return 'semanal';
  if (d <= 16) return 'quinzenal';
  if (d <= 35) return 'mensal';
  if (d <= 70) return 'bimestral';
  if (d <= 100) return 'trimestral';
  if (d <= 200) return 'semestral';
  return 'anual';
}

export function frequencyKindToDays(
  kind: PreventiveFrequencyKind,
  intervalValue?: number,
): number {
  const safeInterval = Number(intervalValue || 0);
  switch (kind) {
    case 'diaria':
      return safeInterval > 0 ? safeInterval : 1;
    case 'semanal':
      return safeInterval > 0 ? safeInterval : 7;
    case 'quinzenal':
      return safeInterval > 0 ? safeInterval : 15;
    case 'mensal':
      return safeInterval > 0 ? safeInterval : 30;
    case 'bimestral':
      return safeInterval > 0 ? safeInterval : 60;
    case 'trimestral':
      return safeInterval > 0 ? safeInterval : 90;
    case 'semestral':
      return safeInterval > 0 ? safeInterval : 180;
    case 'anual':
      return safeInterval > 0 ? safeInterval : 365;
    case 'horas':
      // Estimativa operacional padrão: ~16h/dia útil (~480h/mês) para calendário
      return Math.max(7, Math.round((safeInterval > 0 ? safeInterval : 500) / 16));
    default:
      return safeInterval > 0 ? safeInterval : 30;
  }
}

export function addDaysToDateOnly(dateStr: string, days: number): string {
  const clean = dateStr.slice(0, 10);
  const d = new Date(`${clean}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return clean;
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  return d.toISOString().slice(0, 10);
}

/**
 * Calcula automaticamente as próximas N execuções previstas de um plano preventivo.
 */
export function computeNextExecutions(
  plan: Pick<PreventivePlan, 'nextExecutionAt' | 'frequencyKind' | 'frequencyType' | 'intervalValue'>,
  count = 6,
): string[] {
  const results: string[] = [];
  const kind = inferFrequencyKind(plan);
  const stepDays = frequencyKindToDays(kind, plan.intervalValue);
  let current = plan.nextExecutionAt.slice(0, 10);

  for (let i = 0; i < count; i++) {
    results.push(current);
    current = addDaysToDateOnly(current, stepDays);
  }
  return results;
}

/**
 * Reagenda a próxima execução a partir da data programada OU da data real de conclusão.
 */
export function computeRescheduledDate(
  plan: Pick<PreventivePlan, 'nextExecutionAt' | 'frequencyKind' | 'frequencyType' | 'intervalValue' | 'rescheduleBase'>,
  completionDateIso?: string,
  overrideBase?: 'programada' | 'real',
): string {
  const baseMode = overrideBase || plan.rescheduleBase || 'programada';
  const baseDate =
    baseMode === 'real' && completionDateIso
      ? completionDateIso.slice(0, 10)
      : plan.nextExecutionAt.slice(0, 10);
  const stepDays = frequencyKindToDays(inferFrequencyKind(plan), plan.intervalValue);
  return addDaysToDateOnly(baseDate, stepDays);
}

/**
 * Combina tarefas de múltiplos planos preventivos removendo duplicidades (ignorando maiúsculas e espaços extras).
 */
export function combinePreventiveChecklists(
  plans: Array<Pick<PreventivePlan, 'code' | 'tasks'>>,
): string[] {
  const seen = new Set<string>();
  const combined: string[] = [];

  for (const plan of plans) {
    for (const rawTask of plan.tasks || []) {
      const clean = rawTask.trim();
      if (!clean) continue;
      const normalized = clean.toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      combined.push(clean);
    }
  }
  return combined;
}

/**
 * Combina listas de peças previstas somando quantidades de itens iguais.
 */
export function combinePreventiveParts(
  plans: Array<Pick<PreventivePlan, 'plannedParts'>>,
): PlannedPartItem[] {
  const map = new Map<string, PlannedPartItem>();

  for (const plan of plans) {
    for (const item of plan.plannedParts || []) {
      const key = item.partId
        ? `id:${item.partId}`
        : `code:${(item.partCode || item.description).trim().toLowerCase()}`;
      const existing = map.get(key);
      if (existing) {
        existing.quantity = Math.round((existing.quantity + Number(item.quantity || 0)) * 100) / 100;
      } else {
        map.set(key, {
          partId: item.partId ?? null,
          partCode: item.partCode,
          description: item.description,
          quantity: Number(item.quantity || 1),
        });
      }
    }
  }
  return Array.from(map.values());
}

export function buildMergePairKey(plans: Array<Pick<PreventivePlan, 'id' | 'nextExecutionAt'>>): string {
  const parts = [...plans]
    .sort((a, b) => a.id - b.id)
    .map((p) => `${p.id}@${p.nextExecutionAt.slice(0, 10)}`);
  return `pair:${parts.join('|')}`;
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

/**
 * Detecta automaticamente pares/grupos de preventivas próximas do mesmo equipamento
 * dentro da janela configurada pela empresa, ignorando pares marcados como "manter separadas".
 */
export function detectUpcomingMergeGroups(
  plans: PreventivePlan[],
  assets: Asset[],
  windowDays: number,
  dismissedPairs: DismissedMergePair[] = [],
  referenceDate: Date = new Date(),
): DetectedMergeGroup[] {
  const safeWindow = Math.max(1, Number(windowDays || 7));
  const dismissedKeys = new Set(dismissedPairs.map((d) => d.pairKey));
  const refMid = new Date(`${referenceDate.toISOString().slice(0, 10)}T12:00:00Z`);

  const byAsset = new Map<number, PreventivePlan[]>();
  for (const p of plans) {
    if (p.deletedAt || !p.active) continue;
    const list = byAsset.get(p.assetId) || [];
    list.push(p);
    byAsset.set(p.assetId, list);
  }

  const groups: DetectedMergeGroup[] = [];

  for (const [assetId, assetPlans] of byAsset.entries()) {
    if (assetPlans.length < 2) continue;
    const asset = assets.find((a) => a.id === assetId && !a.deletedAt);
    if (!asset) continue;

    const sorted = [...assetPlans].sort((a, b) =>
      a.nextExecutionAt.localeCompare(b.nextExecutionAt),
    );

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        const da = new Date(`${a.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        const db = new Date(`${b.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        const gapDays = Math.round(Math.abs(db.getTime() - da.getTime()) / 86400000);
        const daysFromRefMin = Math.round((Math.min(da.getTime(), db.getTime()) - refMid.getTime()) / 86400000);
        const daysFromRefMax = Math.round((Math.max(da.getTime(), db.getTime()) - refMid.getTime()) / 86400000);

        if (gapDays > safeWindow || daysFromRefMax > 45 || daysFromRefMin < -14) continue;

        const pairPlans = [a, b];
        const pairKey = buildMergePairKey(pairPlans);
        if (dismissedKeys.has(pairKey)) continue;

        const earliest = a.nextExecutionAt.slice(0, 10) <= b.nextExecutionAt.slice(0, 10) ? a.nextExecutionAt.slice(0, 10) : b.nextExecutionAt.slice(0, 10);
        const latest = a.nextExecutionAt.slice(0, 10) >= b.nextExecutionAt.slice(0, 10) ? a.nextExecutionAt.slice(0, 10) : b.nextExecutionAt.slice(0, 10);

        const mappedPlans = pairPlans.map((p) => {
          const fk = inferFrequencyKind(p);
          return {
            id: p.id,
            code: p.code,
            title: p.title,
            frequencyKind: fk,
            frequencyLabel: FREQUENCY_KIND_LABELS[fk],
            nextExecutionAt: p.nextExecutionAt.slice(0, 10),
            estimatedHours: Number(p.estimatedHours || 2),
            tasksCount: (p.tasks || []).length,
            partsCount: (p.plannedParts || []).length,
          };
        });

        const fmt = (d: string) => {
          const [y, m, day] = d.split('-');
          return `${day}/${m}/${y}`;
        };

        const totalEstimatedHours = Math.round(
          mappedPlans.reduce((s, p) => s + p.estimatedHours, 0) * 100,
        ) / 100;

        groups.push({
          pairKey,
          assetId,
          assetTag: asset.tag,
          assetName: asset.name,
          earliestDate: earliest,
          latestDate: latest,
          gapDays,
          plans: mappedPlans,
          combinedTasks: combinePreventiveChecklists(pairPlans),
          combinedParts: combinePreventiveParts(pairPlans),
          totalEstimatedHours,
          message: `O equipamento ${asset.name} (${asset.tag}) tem ${mappedPlans.length} preventivas próximas: ${mappedPlans.map((p) => `${p.frequencyLabel} (${fmt(p.nextExecutionAt)})`).join(' e ')}. Deseja juntar e executar as duas juntas?`,
        });
      }
    }
  }

  return groups.sort((a, b) => a.earliestDate.localeCompare(b.earliestDate));
}

export function escapeHtml(input: string | number | null | undefined): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeHexColor(color: string | null | undefined, fallback = '#2563EB'): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}
