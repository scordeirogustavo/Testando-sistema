import { PUBLIC_DATASET_MODEL } from './publicDatasetModel.ts';

/**
 * Conjunto público/sintético de ESTUDO para alimentar e medir o aprendizado.
 * Não é histórico de cliente, não entra no banco de nenhuma empresa e nunca
 * mistura com dados reais: serve para validar o comportamento das sugestões
 * antes de existir histórico próprio. Fontes e licenças em
 * data/public-datasets/README.md.
 */

export interface StudyTelemetry {
  productType: 'L' | 'M' | 'H';
  airTemperatureK: number;
  processTemperatureK: number;
  rotationalSpeedRpm: number;
  torqueNm: number;
  toolWearMin: number;
}

export type StudyFailureMode = 'TWF' | 'HDF' | 'PWF' | 'OSF' | 'RNF';

export const STUDY_FAILURE_MODES: Record<StudyFailureMode, { label: string; cause: string; action: string }> = {
  TWF: {
    label: 'Desgaste da ferramenta',
    cause: 'Ferramenta no fim da vida útil (desgaste acumulado alto).',
    action: 'Trocar/inspecionar a ferramenta e revisar o intervalo de troca por desgaste.',
  },
  HDF: {
    label: 'Dissipação de calor insuficiente',
    cause: 'Diferença pequena entre temperatura do processo e do ar, com rotação baixa.',
    action: 'Verificar refrigeração/ventilação, limpeza de trocadores e condição de operação.',
  },
  PWF: {
    label: 'Potência fora da faixa',
    cause: 'Potência mecânica (rotação × torque) fora da faixa esperada do processo.',
    action: 'Conferir carga, acionamento e parâmetros de processo antes de liberar a máquina.',
  },
  OSF: {
    label: 'Sobrecarga',
    cause: 'Torque alto combinado com desgaste elevado da ferramenta.',
    action: 'Reduzir carga, inspecionar ferramenta e transmissão; avaliar parada programada.',
  },
  RNF: {
    label: 'Falha aleatória',
    cause: 'Sem padrão claro nas variáveis medidas (falha aleatória do conjunto sintético).',
    action: 'Inspeção geral e registro detalhado da ocorrência para criar histórico próprio.',
  },
};

function features(t: StudyTelemetry): number[] {
  const powerKw = (t.rotationalSpeedRpm * t.torqueNm) / 9549;
  return [
    t.airTemperatureK,
    t.processTemperatureK,
    t.processTemperatureK - t.airTemperatureK,
    t.rotationalSpeedRpm,
    t.torqueNm,
    t.toolWearMin,
    powerKw,
    t.productType === 'L' ? 1 : 0,
    t.productType === 'H' ? 1 : 0,
    (t.toolWearMin * t.torqueNm) / 1000,
  ];
}

export interface StudyRiskResult {
  probability: number;
  score: number;
  level: 'baixo' | 'medio' | 'alto';
  aboveAlertThreshold: boolean;
  factors: string[];
  likelyModes: Array<{ mode: StudyFailureMode; label: string; sharePercent: number; cause: string; action: string }>;
  intervalSuggestion: string;
  disclaimer: string;
}

export function assessStudyTelemetry(t: StudyTelemetry): StudyRiskResult {
  const x = features(t);
  const { means, stdDevs, weights, bias, alertThreshold, failureModeShares } = PUBLIC_DATASET_MODEL;
  const z = bias + x.reduce((sum, value, i) => sum + weights[i] * ((value - means[i]) / stdDevs[i]), 0);
  const probability = 1 / (1 + Math.exp(-z));
  const score = Math.round(probability * 100);
  const level = probability >= 0.5 ? 'alto' : probability >= alertThreshold ? 'medio' : 'baixo';

  const factors: string[] = [];
  if (t.toolWearMin >= 200) factors.push(`Desgaste da ferramenta alto (${t.toolWearMin} min; faixa em que as falhas do estudo sobem de ~2% para ~15%).`);
  else if (t.toolWearMin >= 160) factors.push(`Desgaste da ferramenta se aproximando da faixa crítica (${t.toolWearMin} min).`);
  if (t.processTemperatureK - t.airTemperatureK < 8.6 && t.rotationalSpeedRpm < 1380) {
    factors.push('Pouca dissipação de calor: diferença de temperatura pequena com rotação baixa.');
  }
  const powerKw = (t.rotationalSpeedRpm * t.torqueNm) / 9549;
  if (powerKw < 3.5 || powerKw > 9) factors.push(`Potência mecânica fora da faixa típica (${powerKw.toFixed(1)} kW).`);
  if (t.torqueNm >= 55 && t.toolWearMin >= 150) factors.push('Torque alto com ferramenta desgastada: padrão de sobrecarga no estudo.');
  if (factors.length === 0) factors.push('Variáveis dentro das faixas típicas do conjunto de estudo.');

  // Modos prováveis: participação histórica no estudo, reordenada pelos sinais presentes.
  const boost: Partial<Record<StudyFailureMode, number>> = {};
  if (t.toolWearMin >= 200) boost.TWF = 3;
  if (t.processTemperatureK - t.airTemperatureK < 8.6 && t.rotationalSpeedRpm < 1380) boost.HDF = 3;
  if (powerKw < 3.5 || powerKw > 9) boost.PWF = 3;
  if (t.torqueNm >= 55 && t.toolWearMin >= 150) boost.OSF = 3;
  const weighted = (Object.keys(STUDY_FAILURE_MODES) as StudyFailureMode[])
    .map((mode) => ({ mode, weight: (failureModeShares[mode] || 0) * (boost[mode] || 1) }))
    .sort((a, b) => b.weight - a.weight);
  const totalWeight = weighted.reduce((s, w) => s + w.weight, 0) || 1;
  const likelyModes = weighted.slice(0, 3).map(({ mode, weight }) => ({
    mode,
    label: STUDY_FAILURE_MODES[mode].label,
    sharePercent: Math.round((weight / totalWeight) * 100),
    cause: STUDY_FAILURE_MODES[mode].cause,
    action: STUDY_FAILURE_MODES[mode].action,
  }));

  const intervalSuggestion =
    t.toolWearMin >= 200
      ? 'Encurtar: inspecionar/trocar a ferramenta agora e revisar o intervalo por desgaste (no estudo, falha salta após 200 min).'
      : t.toolWearMin >= 160
        ? 'Manter com atenção: programar inspeção de desgaste na próxima preventiva.'
        : 'Manter o intervalo atual; desgaste ainda fora da faixa crítica do estudo.';

  return {
    probability: Math.round(probability * 1000) / 1000,
    score,
    level,
    aboveAlertThreshold: probability >= alertThreshold,
    factors,
    likelyModes,
    intervalSuggestion,
    disclaimer:
      'Estimativa treinada em dado público/sintético de estudo (AI4I 2020). Não é previsão garantida ' +
      'nem substitui o histórico real da empresa; use para validar o comportamento, não para decidir sozinho.',
  };
}

export function publicStudyOverview() {
  return {
    label: 'Conjunto público/sintético de estudo — não é dado de cliente',
    sources: PUBLIC_DATASET_MODEL.sources,
    metrics: PUBLIC_DATASET_MODEL.metrics,
    examples: PUBLIC_DATASET_MODEL.examples.map((example) => ({
      ...example,
      assessment: assessStudyTelemetry(example.telemetry),
    })),
    textExamples: PUBLIC_DATASET_MODEL.textExamples,
    limits: PUBLIC_DATASET_MODEL.limits,
  };
}
