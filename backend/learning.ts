import { addDaysToDateOnly, frequencyKindToDays, inferFrequencyKind } from './planning.ts';
import type {
  Asset,
  Company,
  DatabaseState,
  LearningConfidence,
  LearningFactor,
  LearningSuggestion,
  PreventivePlan,
  WorkOrder,
} from './types.ts';

/**
 * Sistemas de aprendizado do Disponzo — DESATIVADOS por padrão.
 *
 * Estatística e regras explicáveis sobre o histórico real da própria empresa
 * (OS, falhas, causas, tempos, preventivas). Sem serviço externo, sem enviar
 * dado de cliente para fora e sem caixa-preta: toda sugestão carrega fatores,
 * base de dados usada e nível de confiança, e só vira ação com aprovação
 * humana registrada. A arquitetura (funções puras sobre o estado) permite
 * trocar/complementar com ML no futuro sem mudar as rotas.
 *
 * Isolamento: toda função recebe companyId e filtra por ele. Nenhum cálculo
 * mistura dados de empresas diferentes.
 */

export function isLearningEnabled(company: Pick<Company, 'learningEnabled'> | null | undefined): boolean {
  return company?.learningEnabled === true;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value.length <= 10 ? `${value}T12:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysBetween(a: Date, b: Date): number {
  return Math.floor((b.getTime() - a.getTime()) / DAY_MS);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isFailureOrder(wo: WorkOrder): boolean {
  return (
    !wo.deletedAt &&
    wo.status === 'concluida' &&
    (wo.orderType === 'corretiva_emergencial' || wo.orderType === 'corretiva_planejada')
  );
}

function failureDate(wo: WorkOrder): Date | null {
  return parseDate(wo.completedAt || wo.openedAt);
}

function confidenceFromSamples(samples: number, altaAt: number, mediaAt: number): {
  confidence: LearningConfidence;
  reason: string;
} {
  if (samples >= altaAt) return { confidence: 'alta', reason: `Base ampla: ${samples} registros no histórico.` };
  if (samples >= mediaAt) return { confidence: 'media', reason: `Base moderada: ${samples} registros no histórico.` };
  return { confidence: 'baixa', reason: `Base pequena: apenas ${samples} registro(s); trate como indício, não como certeza.` };
}

// ---------------------------------------------------------------------------
// 1) Risco de falha por equipamento
// ---------------------------------------------------------------------------

export const MIN_FAILURES_FOR_RISK = 3;

export interface FailureRisk {
  assetId: number;
  assetTag: string;
  assetName: string;
  criticality: Asset['criticality'];
  status: Asset['status'];
  score: number; // 0..100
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

export interface InsufficientHistory {
  assetId: number;
  assetTag: string;
  assetName: string;
  failuresCount: number;
  reason: string;
}

export function computeFailureRisks(
  db: Pick<DatabaseState, 'assets' | 'workOrders' | 'preventivePlans'>,
  companyId: number,
  now: Date = new Date(),
): { risks: FailureRisk[]; insufficient: InsufficientHistory[] } {
  const risks: FailureRisk[] = [];
  const insufficient: InsufficientHistory[] = [];

  const assets = db.assets.filter(
    (a) => !a.deletedAt && a.companyId === companyId && a.status !== 'desativado' &&
      (a.hierarchyLevel === 'maquina' || a.hierarchyLevel === 'componente' || a.hierarchyLevel === 'linha'),
  );

  for (const asset of assets) {
    const failures = db.workOrders
      .filter((wo) => wo.companyId === companyId && wo.assetId === asset.id && isFailureOrder(wo))
      .map((wo) => ({ wo, date: failureDate(wo) }))
      .filter((f): f is { wo: WorkOrder; date: Date } => f.date !== null)
      .sort((a, b) => a.date.getTime() - b.date.getTime());

    if (failures.length < MIN_FAILURES_FOR_RISK) {
      insufficient.push({
        assetId: asset.id,
        assetTag: asset.tag,
        assetName: asset.name,
        failuresCount: failures.length,
        reason: `Dados insuficientes: ${failures.length} falha(s) registrada(s); o mínimo para estimar risco é ${MIN_FAILURES_FOR_RISK}.`,
      });
      continue;
    }

    const intervals: number[] = [];
    for (let i = 1; i < failures.length; i++) {
      intervals.push(Math.max(1, daysBetween(failures[i - 1].date, failures[i].date)));
    }
    const mtbfDays = intervals.length
      ? round1(intervals.reduce((s, v) => s + v, 0) / intervals.length)
      : null;
    const lastFailure = failures[failures.length - 1].date;
    const daysSinceLast = Math.max(0, daysBetween(lastFailure, now));
    const recent90 = failures.filter((f) => daysBetween(f.date, now) <= 90).length;
    const overduePreventives = db.preventivePlans.filter(
      (p) =>
        !p.deletedAt && p.active && p.companyId === companyId && p.assetId === asset.id &&
        (parseDate(p.nextExecutionAt)?.getTime() ?? Infinity) < now.getTime(),
    ).length;

    const factors: LearningFactor[] = [];
    const explanation: string[] = [];

    // Fator 1 (0-40): tempo desde a última falha em relação ao MTBF histórico
    let timePoints = 0;
    if (mtbfDays && mtbfDays > 0) {
      const ratio = daysSinceLast / mtbfDays;
      timePoints = Math.round(Math.min(ratio, 1.5) / 1.5 * 40);
      explanation.push(
        `Última falha há ${daysSinceLast} dia(s); MTBF histórico de ${mtbfDays} dia(s) ` +
          `(${Math.round(ratio * 100)}% do intervalo médio entre falhas).`,
      );
    }
    factors.push({
      label: 'Tempo desde a última falha vs. MTBF',
      value: mtbfDays ? `${daysSinceLast}d de ${mtbfDays}d` : 'sem MTBF',
      points: timePoints,
      maxPoints: 40,
    });

    // Fator 2 (0-25): quebras recentes (90 dias)
    const recentPoints = recent90 >= 3 ? 25 : recent90 === 2 ? 18 : recent90 === 1 ? 10 : 0;
    factors.push({
      label: 'Quebras nos últimos 90 dias',
      value: String(recent90),
      points: recentPoints,
      maxPoints: 25,
    });
    explanation.push(`${recent90} quebra(s) corretiva(s) nos últimos 90 dias.`);

    // Fator 3 (0-20): preventivas atrasadas do equipamento
    const overduePoints = overduePreventives >= 2 ? 20 : overduePreventives === 1 ? 12 : 0;
    factors.push({
      label: 'Preventivas atrasadas',
      value: String(overduePreventives),
      points: overduePoints,
      maxPoints: 20,
    });
    if (overduePreventives > 0) {
      explanation.push(`${overduePreventives} plano(s) preventivo(s) vencido(s) sem execução.`);
    }

    // Fator 4 (0-10): criticidade
    const critPoints = asset.criticality === 'A' ? 10 : asset.criticality === 'B' ? 6 : 3;
    factors.push({
      label: 'Criticidade do equipamento',
      value: asset.criticality,
      points: critPoints,
      maxPoints: 10,
    });

    // Fator 5 (0-5): idade / uso, quando houver dado
    const ageYears = asset.year > 0 ? Math.max(0, now.getFullYear() - asset.year) : null;
    const hours = asset.operatingHours || 0;
    let agePoints = 0;
    if ((ageYears !== null && ageYears >= 15) || hours >= 40000) agePoints = 5;
    else if ((ageYears !== null && ageYears >= 8) || hours >= 20000) agePoints = 3;
    else if (ageYears !== null || hours > 0) agePoints = 1;
    factors.push({
      label: 'Idade / horas de operação',
      value: [
        ageYears !== null ? `${ageYears} ano(s)` : null,
        hours > 0 ? `${hours.toLocaleString('pt-BR')} h` : null,
      ].filter(Boolean).join(' · ') || 'sem dado',
      points: agePoints,
      maxPoints: 5,
    });

    const score = Math.min(100, timePoints + recentPoints + overduePoints + critPoints + agePoints);
    const level: FailureRisk['level'] = score >= 65 ? 'alto' : score >= 35 ? 'medio' : 'baixo';
    const conf = confidenceFromSamples(failures.length, 8, 5);

    risks.push({
      assetId: asset.id,
      assetTag: asset.tag,
      assetName: asset.name,
      criticality: asset.criticality,
      status: asset.status,
      score,
      level,
      failuresCount: failures.length,
      mtbfDays,
      daysSinceLastFailure: daysSinceLast,
      recentFailures90d: recent90,
      overduePreventives,
      factors,
      explanation,
      confidence: conf.confidence,
      confidenceReason: conf.reason,
      dataUsed: [
        `${failures.length} OS corretivas concluídas do equipamento`,
        `${overduePreventives} plano(s) preventivo(s) atrasado(s)`,
        'criticidade, ano e horas de operação do cadastro',
      ],
      suggestedAction:
        level === 'alto'
          ? 'Priorizar inspeção/preventiva e deixar peças críticas separadas; avaliar parada programada.'
          : level === 'medio'
            ? 'Incluir na próxima rota de inspeção e acompanhar tendência.'
            : 'Manter rotina atual de preventivas e monitoramento.',
    });
  }

  risks.sort((a, b) => b.score - a.score);
  return { risks, insufficient };
}

// ---------------------------------------------------------------------------
// 2) Sugestão de causa/solução a partir de casos semelhantes (mesma empresa)
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'as', 'os', 'um', 'uma',
  'para', 'com', 'sem', 'que', 'na', 'no', 'nas', 'nos', 'ao', 'à', 'por',
  'foi', 'esta', 'está', 'muito', 'quando', 'durante',
]);

export function tokenize(text: string): Set<string> {
  const normalized = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');
  return new Set(
    normalized.split(/\s+/).filter((w) => w.length >= 3 && !STOPWORDS.has(w)),
  );
}

export interface SimilarCase {
  workOrderId: number;
  code: string;
  assetTag: string;
  similarity: number; // 0..100
  reasons: string[];
  symptom: string;
  rootCause: string;
  actionTaken: string;
  downtimeHours: number;
  totalCost: number;
  completedAt: string | null;
}

export interface CauseSuggestion {
  cause: string;
  occurrences: number;
  sharePercent: number;
  actions: Array<{ action: string; occurrences: number }>;
  avgDowntimeHours: number;
  avgCost: number;
  examples: SimilarCase[];
}

export interface CauseSuggestionResult {
  sufficient: boolean;
  message: string;
  similarCount: number;
  confidence: LearningConfidence;
  confidenceReason: string;
  dataUsed: string[];
  suggestions: CauseSuggestion[];
}

export function suggestCauseSolution(
  db: Pick<DatabaseState, 'assets' | 'workOrders'>,
  companyId: number,
  input: { assetId: number; symptom?: string; description?: string; excludeWorkOrderId?: number },
): CauseSuggestionResult {
  const asset = db.assets.find((a) => a.id === input.assetId && a.companyId === companyId && !a.deletedAt);
  const queryTokens = tokenize(`${input.symptom || ''} ${input.description || ''}`);

  const similar: SimilarCase[] = [];
  for (const wo of db.workOrders) {
    // Isolamento absoluto: só histórico da mesma empresa.
    if (wo.companyId !== companyId || wo.deletedAt) continue;
    if (input.excludeWorkOrderId && wo.id === input.excludeWorkOrderId) continue;
    if (wo.status !== 'concluida') continue;
    if (!wo.rootCause?.trim() && !wo.actionTaken?.trim()) continue;

    let similarity = 0;
    const reasons: string[] = [];
    if (wo.assetId === input.assetId) {
      similarity += 50;
      reasons.push('mesmo equipamento');
    } else if (asset?.equipmentTypeId) {
      const other = db.assets.find((a) => a.id === wo.assetId && a.companyId === companyId);
      if (other?.equipmentTypeId && other.equipmentTypeId === asset.equipmentTypeId) {
        similarity += 25;
        reasons.push('mesmo tipo de equipamento');
      }
    }
    const caseTokens = tokenize(`${wo.symptom || ''} ${wo.description || ''} ${wo.failureMode || ''}`);
    const shared = [...queryTokens].filter((t) => caseTokens.has(t));
    if (queryTokens.size > 0 && shared.length > 0) {
      const overlap = shared.length / Math.max(queryTokens.size, 1);
      similarity += Math.round(Math.min(1, overlap) * 35);
      reasons.push(`sintoma parecido (${shared.slice(0, 4).join(', ')})`);
    }
    if (similarity < 30) continue;

    const caseAsset = db.assets.find((a) => a.id === wo.assetId && a.companyId === companyId);
    similar.push({
      workOrderId: wo.id,
      code: wo.code,
      assetTag: caseAsset?.tag || '',
      similarity: Math.min(100, similarity),
      reasons,
      symptom: wo.symptom || '',
      rootCause: wo.rootCause || '',
      actionTaken: wo.actionTaken || '',
      downtimeHours: wo.downtimeHours || 0,
      totalCost: wo.totalCost || 0,
      completedAt: wo.completedAt,
    });
  }

  similar.sort((a, b) => b.similarity - a.similarity);

  if (similar.length === 0) {
    return {
      sufficient: false,
      message:
        'Nenhum caso semelhante encontrado no histórico desta empresa. ' +
        'Registre causa raiz e ação tomada ao concluir esta OS para alimentar sugestões futuras.',
      similarCount: 0,
      confidence: 'baixa',
      confidenceReason: 'Sem casos semelhantes, não há base para sugerir.',
      dataUsed: ['OS concluídas da própria empresa com causa/ação registradas'],
      suggestions: [],
    };
  }

  const byCause = new Map<string, SimilarCase[]>();
  for (const c of similar) {
    const key = (c.rootCause || 'Causa não registrada').trim();
    byCause.set(key, [...(byCause.get(key) || []), c]);
  }

  const suggestions: CauseSuggestion[] = [...byCause.entries()]
    .map(([cause, cases]) => {
      const actionCounts = new Map<string, number>();
      for (const c of cases) {
        const action = c.actionTaken.trim();
        if (action) actionCounts.set(action, (actionCounts.get(action) || 0) + 1);
      }
      return {
        cause,
        occurrences: cases.length,
        sharePercent: Math.round((cases.length / similar.length) * 100),
        actions: [...actionCounts.entries()]
          .map(([action, occurrences]) => ({ action, occurrences }))
          .sort((a, b) => b.occurrences - a.occurrences)
          .slice(0, 3),
        avgDowntimeHours: round1(cases.reduce((s, c) => s + c.downtimeHours, 0) / cases.length),
        avgCost: Math.round((cases.reduce((s, c) => s + c.totalCost, 0) / cases.length) * 100) / 100,
        examples: cases.slice(0, 3),
      };
    })
    .sort((a, b) => b.occurrences - a.occurrences)
    .slice(0, 5);

  const conf = confidenceFromSamples(similar.length, 5, 3);
  return {
    sufficient: true,
    message: `${similar.length} caso(s) semelhante(s) no histórico desta empresa, ranqueados por frequência da causa.`,
    similarCount: similar.length,
    confidence: conf.confidence,
    confidenceReason: conf.reason,
    dataUsed: [
      `${similar.length} OS concluídas semelhantes (mesma empresa)`,
      'causa raiz, ação tomada, parada e custo registrados nessas OS',
    ],
    suggestions,
  };
}

// ---------------------------------------------------------------------------
// 3) Ajuste de intervalo preventivo
// ---------------------------------------------------------------------------

export const MIN_EXECUTIONS_FOR_INTERVAL = 4;

const NO_FINDING_PATTERNS = [
  'sem anomalia', 'sem achado', 'sem alterac', 'nenhuma anomalia', 'nenhum achado',
  'dentro do normal', 'condicoes normais', 'condições normais', 'tudo normal', 'sem desgaste',
];

function looksLikeNoFinding(wo: WorkOrder): boolean {
  const text = `${wo.actionTaken || ''} ${wo.rootCause || ''} ${wo.description || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return NO_FINDING_PATTERNS.some((p) => text.includes(p.normalize('NFD').replace(/[̀-ͯ]/g, '')));
}

export interface IntervalAnalysis {
  planId: number;
  planCode: string;
  planTitle: string;
  assetId: number;
  assetTag: string;
  currentIntervalDays: number;
  executions: number;
  failuresBetween: number;
  noFindingExecutions: number;
  lateExecutions: number;
  avgActualHours: number;
  avgCost: number;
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

export function analyzePreventiveIntervals(
  db: Pick<DatabaseState, 'assets' | 'workOrders' | 'preventivePlans'>,
  companyId: number,
  now: Date = new Date(),
): IntervalAnalysis[] {
  const results: IntervalAnalysis[] = [];
  const plans = db.preventivePlans.filter(
    (p) => !p.deletedAt && p.active && p.companyId === companyId,
  );

  for (const plan of plans) {
    const asset = db.assets.find((a) => a.id === plan.assetId && a.companyId === companyId);
    const currentIntervalDays = frequencyKindToDays(inferFrequencyKind(plan), plan.intervalValue);

    const executions = db.workOrders
      .filter(
        (wo) =>
          wo.companyId === companyId && !wo.deletedAt && wo.status === 'concluida' &&
          wo.orderType === 'preventiva' &&
          ((wo.sourcePlanIds || []).includes(plan.id) ||
            (wo.sourcePlanCodes || []).includes(plan.code)),
      )
      .sort((a, b) => String(a.completedAt || a.openedAt).localeCompare(String(b.completedAt || b.openedAt)));

    const firstExec = executions.length ? parseDate(executions[0].completedAt || executions[0].openedAt) : null;
    const windowStart = firstExec || parseDate(plan.firstExecutionAt) || now;
    const failuresBetween = db.workOrders.filter((wo) => {
      if (wo.companyId !== companyId || wo.assetId !== plan.assetId || !isFailureOrder(wo)) return false;
      const d = failureDate(wo);
      return d !== null && d.getTime() >= windowStart.getTime() && d.getTime() <= now.getTime();
    }).length;

    const noFinding = executions.filter(looksLikeNoFinding).length;
    const late = executions.filter((wo) => {
      const done = parseDate(wo.completedAt);
      const due = parseDate(wo.dueDate);
      return done !== null && due !== null && done.getTime() > due.getTime() + DAY_MS;
    }).length;
    const avgActualHours = executions.length
      ? round1(executions.reduce((s, wo) => s + (wo.actualHours || 0), 0) / executions.length)
      : plan.estimatedHours || 0;
    const avgCost = executions.length
      ? Math.round((executions.reduce((s, wo) => s + (wo.totalCost || 0), 0) / executions.length) * 100) / 100
      : 0;

    const base: Omit<IntervalAnalysis, 'sufficient' | 'reason' | 'recommendation' | 'suggestedIntervalDays' | 'explanation' | 'impact' | 'confidence' | 'confidenceReason'> = {
      planId: plan.id,
      planCode: plan.code,
      planTitle: plan.title,
      assetId: plan.assetId,
      assetTag: asset?.tag || '',
      currentIntervalDays,
      executions: executions.length,
      failuresBetween,
      noFindingExecutions: noFinding,
      lateExecutions: late,
      avgActualHours,
      avgCost,
      dataUsed: [
        `${executions.length} execução(ões) preventiva(s) concluída(s) do plano`,
        `${failuresBetween} falha(s) corretiva(s) do equipamento no período`,
        'atrasos, achados registrados, tempo e custo médio das execuções',
      ],
    };

    if (plan.frequencyType === 'horas' || inferFrequencyKind(plan) === 'horas') {
      results.push({
        ...base, sufficient: false,
        reason: 'Plano por horas de operação: ajuste automático de intervalo em dias não se aplica.',
        recommendation: null, suggestedIntervalDays: null, explanation: [], impact: null,
        confidence: 'baixa', confidenceReason: 'Fora do escopo desta análise.',
      });
      continue;
    }

    if (executions.length < MIN_EXECUTIONS_FOR_INTERVAL) {
      results.push({
        ...base, sufficient: false,
        reason: `Dados insuficientes: ${executions.length} execução(ões); o mínimo para sugerir ajuste é ${MIN_EXECUTIONS_FOR_INTERVAL}.`,
        recommendation: null, suggestedIntervalDays: null, explanation: [], impact: null,
        confidence: 'baixa', confidenceReason: 'Histórico de execuções pequeno demais.',
      });
      continue;
    }

    const explanation: string[] = [
      `${executions.length} execuções analisadas; ${failuresBetween} falha(s) corretiva(s) do equipamento no período.`,
      `${noFinding} de ${executions.length} execuções sem achado registrado (${Math.round((noFinding / executions.length) * 100)}%).`,
    ];
    if (late > 0) {
      explanation.push(
        `${late} execução(ões) atrasada(s): atraso de execução não é evidência de intervalo errado; ` +
          'corrija a aderência antes de mexer no prazo.',
      );
    }

    let recommendation: IntervalAnalysis['recommendation'] = 'manter';
    let suggested: number | null = null;
    const failuresPerCycle = failuresBetween / executions.length;

    if (failuresBetween >= 2 || failuresPerCycle >= 0.5) {
      recommendation = 'encurtar';
      suggested = Math.max(7, Math.round(currentIntervalDays * 0.75));
      explanation.push(
        'Falhas entre preventivas indicam que o intervalo atual pode estar longo para o modo de falha dominante.',
      );
    } else if (failuresBetween === 0 && executions.length >= 6 && noFinding / executions.length >= 0.8) {
      recommendation = 'alongar';
      suggested = Math.min(365, Math.round(currentIntervalDays * 1.25));
      explanation.push(
        'Sem falhas no período e maioria das execuções sem achado: há espaço para alongar com cautela (+25%).',
      );
    } else {
      explanation.push('Evidência atual não sustenta mudar o intervalo; manter e continuar registrando achados.');
    }
    if (suggested !== null && suggested === currentIntervalDays) {
      recommendation = 'manter';
      suggested = null;
    }

    let impact: string | null = null;
    if (suggested) {
      const perYearNow = 365 / currentIntervalDays;
      const perYearNew = 365 / suggested;
      const hoursDiff = round1((perYearNew - perYearNow) * (avgActualHours || plan.estimatedHours || 0));
      impact =
        `Execuções/ano: ${round1(perYearNow)} → ${round1(perYearNew)}; ` +
        `impacto estimado de ${hoursDiff >= 0 ? '+' : ''}${hoursDiff} h/ano de mão de obra` +
        (avgCost > 0 ? ` e custo médio de R$ ${avgCost.toFixed(2)} por execução.` : '.');
    }

    const conf = confidenceFromSamples(executions.length, 8, 6);
    results.push({
      ...base, sufficient: true, reason: '', recommendation,
      suggestedIntervalDays: suggested, explanation, impact,
      confidence: conf.confidence, confidenceReason: conf.reason,
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Geração de sugestões pendentes + aplicação após aprovação humana
// ---------------------------------------------------------------------------

export type NewLearningSuggestion = Omit<
  LearningSuggestion,
  'id' | 'status' | 'decidedByUserId' | 'decidedByName' | 'decidedAt' | 'decisionNote' | 'appliedAt' | 'createdAt' | 'updatedAt' | 'deletedAt'
>;

/** Sugestões pendentes derivadas das análises (risco médio/alto e ajuste de intervalo). */
export function buildPendingSuggestions(
  db: Pick<DatabaseState, 'assets' | 'workOrders' | 'preventivePlans'>,
  companyId: number,
  now: Date = new Date(),
): NewLearningSuggestion[] {
  const out: NewLearningSuggestion[] = [];
  const { risks } = computeFailureRisks(db, companyId, now);
  for (const risk of risks) {
    if (risk.level === 'baixo') continue;
    out.push({
      companyId,
      kind: 'risco_falha',
      dedupeKey: `risco:${risk.assetId}`,
      assetId: risk.assetId,
      assetTag: risk.assetTag,
      assetName: risk.assetName,
      title: `Risco de falha ${risk.level} — ${risk.assetTag} ${risk.assetName}`,
      summary: `Score ${risk.score}/100 com base em ${risk.failuresCount} falhas históricas.`,
      explanation: risk.explanation,
      factors: risk.factors,
      confidence: risk.confidence,
      confidenceReason: risk.confidenceReason,
      dataUsed: risk.dataUsed,
      score: risk.score,
      level: risk.level,
      suggestedAction: risk.suggestedAction,
    });
  }

  for (const analysis of analyzePreventiveIntervals(db, companyId, now)) {
    if (!analysis.sufficient || !analysis.suggestedIntervalDays) continue;
    out.push({
      companyId,
      kind: 'intervalo_preventivo',
      dedupeKey: `intervalo:${analysis.planId}:${analysis.currentIntervalDays}->${analysis.suggestedIntervalDays}`,
      assetId: analysis.assetId,
      assetTag: analysis.assetTag,
      planId: analysis.planId,
      planCode: analysis.planCode,
      title: `${analysis.recommendation === 'encurtar' ? 'Encurtar' : 'Alongar'} intervalo — ${analysis.planCode} ${analysis.planTitle}`,
      summary: `De ${analysis.currentIntervalDays} para ${analysis.suggestedIntervalDays} dias. ${analysis.impact || ''}`.trim(),
      explanation: analysis.explanation,
      factors: [
        { label: 'Execuções analisadas', value: String(analysis.executions) },
        { label: 'Falhas entre preventivas', value: String(analysis.failuresBetween) },
        { label: 'Execuções sem achado', value: `${analysis.noFindingExecutions}/${analysis.executions}` },
        { label: 'Execuções atrasadas', value: String(analysis.lateExecutions) },
      ],
      confidence: analysis.confidence,
      confidenceReason: analysis.confidenceReason,
      dataUsed: analysis.dataUsed,
      suggestedAction:
        analysis.recommendation === 'encurtar'
          ? 'Aprovar para encurtar o intervalo do plano (aplica só após sua aprovação).'
          : 'Aprovar para alongar o intervalo do plano (aplica só após sua aprovação).',
      currentIntervalDays: analysis.currentIntervalDays,
      suggestedIntervalDays: analysis.suggestedIntervalDays,
    });
  }
  return out;
}

/**
 * Aplica o novo intervalo SOMENTE após aprovação humana registrada.
 * Recalcula a próxima execução a partir da última; se já venceu, fica para hoje.
 */
export function applyApprovedInterval(
  plan: PreventivePlan,
  suggestedIntervalDays: number,
  todayDateOnly: string,
): { previousIntervalDays: number; nextExecutionAt: string } {
  const previousIntervalDays = frequencyKindToDays(inferFrequencyKind(plan), plan.intervalValue);
  plan.intervalValue = suggestedIntervalDays;
  plan.frequencyType = 'dias';
  plan.frequencyKind = inferFrequencyKind({ frequencyType: 'dias', intervalValue: suggestedIntervalDays });
  const base = plan.lastExecutionAt ? plan.lastExecutionAt.slice(0, 10) : null;
  const computed = base ? addDaysToDateOnly(base, suggestedIntervalDays) : plan.nextExecutionAt;
  plan.nextExecutionAt = computed < todayDateOnly ? todayDateOnly : computed;
  return { previousIntervalDays, nextExecutionAt: plan.nextExecutionAt };
}
