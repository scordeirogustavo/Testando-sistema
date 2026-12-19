import React, { useCallback, useEffect, useState } from 'react';
import {
  BrainCircuit,
  Check,
  History,
  Info,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  type CauseSuggestionResult,
  type FailureRisk,
  type IntervalAnalysis,
  type LearningConfidence,
  type LearningSuggestion,
} from '../types.ts';

/**
 * Tela "Aprendizado" — só existe quando o Dono ativou a flag da empresa.
 * Sugestões estatísticas explicáveis; nada é aplicado sem aprovação humana.
 */

interface PublicStudy {
  label: string;
  sources: Array<{ name: string; license: string; attribution: string; use: string }>;
  metrics: {
    dataset: string; records: number; failures: number; trainSize: number; testSize: number;
    test: { precision: number; recall: number; f1: number; accuracy: number; auc: number; tp: number; fp: number; fn: number };
    note: string;
  };
  examples: Array<{
    title: string; actualFailure: boolean; actualModes: string[];
    assessment: {
      score: number; level: string; factors: string[]; intervalSuggestion: string;
      likelyModes: Array<{ label: string; sharePercent: number; cause: string; action: string }>;
    };
  }>;
  textExamples: Array<{ source: string; text: string }>;
  limits: string[];
}

interface LearningOverview {
  enabled: boolean;
  publicStudy?: PublicStudy;
  risks: FailureRisk[];
  insufficient: Array<{ assetId: number; assetTag: string; assetName: string; failuresCount: number; reason: string }>;
  intervalAnalyses: IntervalAnalysis[];
  pending: LearningSuggestion[];
  decisions: LearningSuggestion[];
  disclaimer: string;
}

const CONFIDENCE_LABEL: Record<LearningConfidence, string> = {
  baixa: 'Confiança baixa',
  media: 'Confiança média',
  alta: 'Confiança alta',
};

const LEVEL_STYLE: Record<string, string> = {
  alto: 'bg-red-100 text-red-800 border-red-200',
  medio: 'bg-amber-100 text-amber-800 border-amber-200',
  baixo: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

function ConfidenceBadge({ confidence, reason }: { confidence: LearningConfidence; reason: string }) {
  return (
    <span
      title={reason}
      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
    >
      <Info className="h-3 w-3" /> {CONFIDENCE_LABEL[confidence]}
    </span>
  );
}

function ExplanationDetails({
  explanation,
  dataUsed,
  confidenceReason,
}: {
  explanation: string[];
  dataUsed: string[];
  confidenceReason: string;
}) {
  return (
    <details className="mt-2 text-xs text-slate-600">
      <summary className="cursor-pointer font-semibold text-blue-700 hover:underline">
        Por que esta sugestão? (base e dados usados)
      </summary>
      <ul className="mt-1.5 list-disc space-y-1 pl-5">
        {explanation.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
        <li>
          <strong>Dados usados:</strong> {dataUsed.join('; ')}.
        </li>
        <li>
          <strong>Confiança:</strong> {confidenceReason}
        </li>
      </ul>
    </details>
  );
}

export function SuggestionCard({
  suggestion,
  onDecided,
}: {
  suggestion: LearningSuggestion;
  onDecided: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function decide(decision: 'aceita' | 'recusada') {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/learning/suggestions/${suggestion.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
      });
      onDecided();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao registrar decisão.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold text-slate-900">{suggestion.title}</h3>
        <div className="flex shrink-0 flex-wrap gap-1.5">
          {suggestion.level && (
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${LEVEL_STYLE[suggestion.level]}`}>
              Risco {suggestion.level}
              {suggestion.score !== null && suggestion.score !== undefined ? ` · ${suggestion.score}/100` : ''}
            </span>
          )}
          <ConfidenceBadge confidence={suggestion.confidence} reason={suggestion.confidenceReason} />
        </div>
      </div>
      {suggestion.summary && <p className="mt-1 text-sm text-slate-600">{suggestion.summary}</p>}
      {suggestion.factors.length > 0 && (
        <ul className="mt-2 grid grid-cols-1 gap-1 text-xs text-slate-600 sm:grid-cols-2">
          {suggestion.factors.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
              <span>{f.label}</span>
              <strong className="tabular-nums">
                {f.value}
                {f.points !== undefined && f.maxPoints ? ` (${f.points}/${f.maxPoints} pts)` : ''}
              </strong>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm text-slate-700">
        <strong>Ação sugerida:</strong> {suggestion.suggestedAction}
      </p>
      <ExplanationDetails
        explanation={suggestion.explanation}
        dataUsed={suggestion.dataUsed}
        confidenceReason={suggestion.confidenceReason}
      />
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Observação da decisão (opcional)"
          aria-label="Observação da decisão"
          className="min-h-[44px] flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => decide('aceita')}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 sm:flex-none"
          >
            <Check className="h-4 w-4" /> Aceitar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => decide('recusada')}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:flex-none"
          >
            <X className="h-4 w-4" /> Recusar
          </button>
        </div>
      </div>
      {suggestion.kind === 'intervalo_preventivo' && (
        <p className="mt-2 text-xs text-slate-500">
          Aceitar aplica o novo intervalo ao plano e registra quem aprovou. Recusar mantém o prazo atual.
        </p>
      )}
    </article>
  );
}

export function LearningView() {
  const [data, setData] = useState<LearningOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<LearningOverview>('/learning/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar o aprendizado.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function refreshSuggestions() {
    setRefreshing(true);
    setError('');
    try {
      await apiRequest('/learning/refresh', { method: 'POST', body: JSON.stringify({}) });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao gerar sugestões.');
    } finally {
      setRefreshing(false);
    }
  }

  if (loading) return <p className="text-sm text-slate-500">Carregando aprendizado…</p>;
  if (error && !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
    );
  }
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4">
        <p className="flex items-start gap-2 text-sm text-indigo-900">
          <BrainCircuit className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            <strong>Aprendizado a partir do histórico da sua empresa.</strong> {data.disclaimer}{' '}
            Nenhum dado sai do sistema e nenhuma sugestão altera prazo, cria OS ou muda plano sozinha.
          </span>
        </p>
        <button
          type="button"
          onClick={refreshSuggestions}
          disabled={refreshing}
          className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Gerando…' : 'Gerar/atualizar sugestões'}
        </button>
        {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      </div>

      <section aria-label="Sugestões pendentes" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900">
          <Sparkles className="h-5 w-5 text-indigo-600" /> Sugestões pendentes ({data.pending.length})
        </h2>
        {data.pending.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            Nenhuma sugestão pendente. Use “Gerar/atualizar sugestões” para analisar o histórico atual.
          </p>
        ) : (
          data.pending.map((s) => <SuggestionCard key={s.id} suggestion={s} onDecided={load} />)
        )}
      </section>

      <section aria-label="Risco de falha por equipamento" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900">
          <ShieldAlert className="h-5 w-5 text-red-600" /> Risco de falha por equipamento
        </h2>
        {data.risks.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            Nenhum equipamento com histórico mínimo de falhas para estimar risco.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data.risks.map((risk) => (
            <article key={risk.assetId} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {risk.assetTag} · {risk.assetName}
                </h3>
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${LEVEL_STYLE[risk.level]}`}>
                  {risk.level} · {risk.score}/100
                </span>
              </div>
              <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
                role="img"
                aria-label={`Score de risco ${risk.score} de 100`}
              >
                <div
                  className={`h-full ${risk.level === 'alto' ? 'bg-red-500' : risk.level === 'medio' ? 'bg-amber-500' : 'bg-emerald-500'}`}
                  style={{ width: `${risk.score}%` }}
                />
              </div>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {risk.factors.map((f, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>{f.label}</span>
                    <strong className="tabular-nums">
                      {f.value}
                      {f.points !== undefined && f.maxPoints ? ` (${f.points}/${f.maxPoints})` : ''}
                    </strong>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-slate-700">
                <strong>Sugestão:</strong> {risk.suggestedAction}
              </p>
              <div className="mt-2">
                <ConfidenceBadge confidence={risk.confidence} reason={risk.confidenceReason} />
              </div>
              <ExplanationDetails
                explanation={risk.explanation}
                dataUsed={risk.dataUsed}
                confidenceReason={risk.confidenceReason}
              />
            </article>
          ))}
        </div>
        {data.insufficient.length > 0 && (
          <details className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            <summary className="cursor-pointer font-semibold text-slate-800">
              Equipamentos com dados insuficientes ({data.insufficient.length})
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {data.insufficient.map((item) => (
                <li key={item.assetId}>
                  <strong>{item.assetTag} · {item.assetName}:</strong> {item.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section aria-label="Análise de intervalos preventivos" className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Intervalos preventivos analisados
        </h2>
        <div className="space-y-3">
          {data.intervalAnalyses.map((a) => (
            <article key={a.planId} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {a.planCode} · {a.planTitle} <span className="font-normal text-slate-500">({a.assetTag})</span>
                </h3>
                <ConfidenceBadge confidence={a.confidence} reason={a.confidenceReason} />
              </div>
              {!a.sufficient ? (
                <p className="mt-1 text-sm text-slate-500">{a.reason}</p>
              ) : (
                <>
                  <p className="mt-1 text-sm text-slate-700">
                    Intervalo atual: <strong>{a.currentIntervalDays} dias</strong> · Recomendação:{' '}
                    <strong>
                      {a.recommendation}
                      {a.suggestedIntervalDays ? ` para ${a.suggestedIntervalDays} dias` : ''}
                    </strong>
                    {a.impact ? ` — ${a.impact}` : ''}
                  </p>
                  <ExplanationDetails
                    explanation={a.explanation}
                    dataUsed={a.dataUsed}
                    confidenceReason={a.confidenceReason}
                  />
                </>
              )}
            </article>
          ))}
          {data.intervalAnalyses.length === 0 && (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
              Nenhum plano preventivo ativo para analisar.
            </p>
          )}
        </div>
      </section>

      {data.publicStudy && (
        <section aria-label="Conjunto público de estudo" className="space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {data.publicStudy.label}
          </h2>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p>
              Medido em {data.publicStudy.metrics.dataset}: {data.publicStudy.metrics.records.toLocaleString('pt-BR')} registros
              ({data.publicStudy.metrics.failures} falhas), treino {data.publicStudy.metrics.trainSize.toLocaleString('pt-BR')} /
              teste {data.publicStudy.metrics.testSize.toLocaleString('pt-BR')}. No teste: precisão{' '}
              {Math.round(data.publicStudy.metrics.test.precision * 100)}%, cobertura{' '}
              {Math.round(data.publicStudy.metrics.test.recall * 100)}%, AUC {data.publicStudy.metrics.test.auc}.
              {' '}{data.publicStudy.metrics.note}
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {data.publicStudy.limits.map((limit, i) => <li key={i}>{limit}</li>)}
            </ul>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {data.publicStudy.examples.map((example, i) => (
              <article key={i} className="rounded-lg border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-900">{example.title}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Realidade do estudo: {example.actualFailure ? `falhou (${example.actualModes.join(', ')})` : 'não falhou'} ·
                  risco estimado {example.assessment.score}/100 ({example.assessment.level})
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
                  {example.assessment.factors.map((f, j) => <li key={j}>{f}</li>)}
                </ul>
                {example.assessment.likelyModes[0] && (
                  <p className="mt-2 text-sm text-slate-700">
                    <strong>Causa provável:</strong> {example.assessment.likelyModes[0].label} —{' '}
                    {example.assessment.likelyModes[0].action}
                  </p>
                )}
                <p className="mt-1 text-sm text-slate-700">
                  <strong>Intervalo:</strong> {example.assessment.intervalSuggestion}
                </p>
              </article>
            ))}
          </div>
          <details className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            <summary className="cursor-pointer font-semibold text-slate-800">Fontes, licenças e exemplos de texto</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {data.publicStudy.sources.map((s, i) => (
                <li key={i}><strong>{s.name}</strong> ({s.license}) — {s.use}. {s.attribution}</li>
              ))}
            </ul>
            <ul className="mt-3 space-y-1 text-xs">
              {data.publicStudy.textExamples.map((t, i) => (
                <li key={i}><span className="font-semibold">{t.source}:</span> “{t.text}”</li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <section aria-label="Histórico de decisões" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold text-slate-900">
          <History className="h-5 w-5 text-slate-500" /> Histórico de decisões ({data.decisions.length})
        </h2>
        {data.decisions.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">
            Nenhuma decisão registrada ainda.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {data.decisions.map((s) => (
              <li key={s.id} className="p-4 text-sm">
                <p className="font-medium text-slate-900">
                  <span className={s.status === 'aceita' ? 'text-emerald-700' : 'text-red-700'}>
                    {s.status === 'aceita' ? 'Aceita' : 'Recusada'}
                  </span>{' '}
                  · {s.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {s.decidedByName || '—'}
                  {s.decidedAt ? ` · ${formatDateTimeBR(s.decidedAt)}` : ''}
                  {s.appliedAt ? ' · aplicada ao plano' : ''}
                  {s.decisionNote ? ` · “${s.decisionNote}”` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Painel pontual de causa/solução para OS/solicitação.
 * Só deve ser renderizado quando a flag da empresa está ativa.
 */
export function LearningCausePanel({
  assetId,
  symptom,
  description,
  workOrderId,
  onUseSuggestion,
}: {
  assetId: number;
  symptom?: string;
  description?: string;
  workOrderId?: number;
  onUseSuggestion?: (cause: string, action: string) => void;
}) {
  const [result, setResult] = useState<CauseSuggestionResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [decided, setDecided] = useState<Record<string, string>>({});

  async function search() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (workOrderId) qs.set('workOrderId', String(workOrderId));
      if (assetId) qs.set('assetId', String(assetId));
      if (symptom) qs.set('symptom', symptom);
      if (description) qs.set('description', description);
      const res = await apiRequest<CauseSuggestionResult>(`/learning/similar-cases?${qs.toString()}`);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar casos semelhantes.');
    } finally {
      setLoading(false);
    }
  }

  async function decide(cause: string, action: string, decision: 'aceita' | 'recusada') {
    try {
      await apiRequest('/learning/cause-decision', {
        method: 'POST',
        body: JSON.stringify({
          workOrderId, assetId, cause, action, decision,
          similarCount: result?.similarCount ?? 0,
        }),
      });
      setDecided((d) => ({ ...d, [cause]: decision }));
      if (decision === 'aceita') onUseSuggestion?.(cause, action);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao registrar decisão.');
    }
  }

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-indigo-900">
          <BrainCircuit className="h-4 w-4" /> Causa/solução de casos semelhantes
        </p>
        <button
          type="button"
          onClick={search}
          disabled={loading || !assetId}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" /> {loading ? 'Buscando…' : 'Ver sugestões do histórico'}
        </button>
      </div>
      <p className="mt-1 text-xs text-indigo-800">
        Baseado só em OS concluídas desta empresa. É sugestão: confira antes de aplicar.
      </p>
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      {result && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-slate-600">
            {result.message} <ConfidenceBadge confidence={result.confidence} reason={result.confidenceReason} />
          </p>
          {result.suggestions.map((s) => (
            <article key={s.cause} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
              <p className="font-semibold text-slate-900">
                {s.cause}{' '}
                <span className="font-normal text-slate-500">
                  ({s.occurrences}× · {s.sharePercent}% dos semelhantes · parada média {s.avgDowntimeHours}h · custo médio {formatCurrencyBRL(s.avgCost)})
                </span>
              </p>
              {s.actions.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
                  {s.actions.map((a) => (
                    <li key={a.action}>
                      {a.action} ({a.occurrences}×)
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-xs text-slate-500">
                Exemplos:{' '}
                {s.examples.map((e) => `${e.code} (${e.assetTag}, ${e.similarity}%: ${e.reasons.join(', ')})`).join(' · ')}
              </p>
              {decided[s.cause] ? (
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  Decisão registrada: {decided[s.cause]}.
                </p>
              ) : (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => decide(s.cause, s.actions[0]?.action || '', 'aceita')}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" /> Usar esta causa
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(s.cause, s.actions[0]?.action || '', 'recusada')}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" /> Não se aplica
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Painel pontual em Planejadas: sugestões pendentes de intervalo.
 * Só deve ser renderizado quando a flag da empresa está ativa.
 */
export function LearningIntervalPanel() {
  const [pending, setPending] = useState<LearningSuggestion[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<LearningOverview>('/learning/overview');
      setPending(res.pending.filter((s) => s.kind === 'intervalo_preventivo'));
    } catch {
      setPending([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!loaded || pending.length === 0) return null;
  return (
    <section aria-label="Sugestões de intervalo preventivo" className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
        <BrainCircuit className="h-4 w-4" /> Sugestões de ajuste de intervalo (aprendizado)
      </h2>
      {pending.map((s) => (
        <SuggestionCard key={s.id} suggestion={s} onDecided={load} />
      ))}
    </section>
  );
}
