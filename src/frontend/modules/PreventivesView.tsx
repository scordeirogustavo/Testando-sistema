import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  GitMerge,
  History,
  List,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal, TableToolbar } from '../components/DataTableControls.tsx';
import { LearningIntervalPanel } from './LearningView.tsx';
import {
  formatDateBR,
  formatDateTimeBR,
  FREQUENCY_KIND_META,
  type DetectedMergeGroup,
  type EquipmentType,
  type ModulePermission,
  type PreventiveFrequencyKind,
  type PreventiveMergeHistoryItem,
  type PreventivePlan,
} from '../types.ts';

interface PreventivePlanRow extends PreventivePlan {
  assetTag: string;
  assetName: string;
  assetHours: number;
  equipmentTypeId: number | null;
  equipmentTypeName: string;
  equipmentTypeColor: string;
  areaId: number | null;
  areaName: string;
  responsibleName: string;
  diffDays: number;
  isOverdue: boolean;
  isDueSoon: boolean;
}

const FREQ_OPTIONS = Object.keys(FREQUENCY_KIND_META) as PreventiveFrequencyKind[];

export function PreventivesView({
  permission,
  learningEnabled = false,
}: {
  permission: ModulePermission;
  learningEnabled?: boolean;
}) {
  const [plans, setPlans] = useState<PreventivePlanRow[]>([]);
  const [compliance, setCompliance] = useState(100);
  const [overdueCount, setOverdueCount] = useState(0);
  const [mergeWindowDays, setMergeWindowDays] = useState(7);
  const [mergeGroups, setMergeGroups] = useState<DetectedMergeGroup[]>([]);
  const [mergeHistory, setMergeHistory] = useState<PreventiveMergeHistoryItem[]>([]);
  const [technicians, setTechnicians] = useState<Array<{ id: number; name: string }>>([]);
  const [assets, setAssets] = useState<Array<{ id: number; tag: string; name: string }>>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<EquipmentType[]>([]);
  const [areas, setAreas] = useState<Array<{ id: number; name: string }>>([]);
  const [parts, setParts] = useState<Array<{ id: number; code: string; description: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState<'lista' | 'calendario_mensal' | 'calendario_semanal' | 'timeline' | 'historico'>('lista');
  const [search, setSearch] = useState('');
  const [assetFilter, setAssetFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [respFilter, setRespFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState<'todos' | 'atrasadas' | '7d' | '30d'>('todos');

  const [customDateByPair, setCustomDateByPair] = useState<Record<string, string>>({});
  const [mergeBusyPair, setMergeBusyPair] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    assetId: '',
    title: '',
    routeType: 'preventiva' as PreventivePlan['routeType'],
    frequencyKind: 'mensal' as PreventiveFrequencyKind,
    intervalValue: 30,
    leadDays: 5,
    estimatedHours: 2,
    teamName: 'Equipe Preventiva',
    nextExecutionAt: '2026-12-22',
    rescheduleBase: 'programada' as 'programada' | 'real',
    responsibleId: '',
    tasksText: 'Verificar nível de óleo e vazamentos\nInspecionar sensores e proteções\nLimpar e lubrificar guias',
    plannedPartId: '',
    plannedPartQty: 1,
  });

  async function loadAll() {
    setLoading(true);
    try {
      const res = await apiRequest<{
        plans: PreventivePlanRow[];
        compliancePercent: number;
        overdueCount: number;
        mergeWindowDays: number;
        mergeGroups: DetectedMergeGroup[];
        mergeHistory: PreventiveMergeHistoryItem[];
        technicians: Array<{ id: number; name: string }>;
        assets: Array<{ id: number; tag: string; name: string }>;
        equipmentTypes: EquipmentType[];
        areas: Array<{ id: number; name: string }>;
        parts: Array<{ id: number; code: string; description: string }>;
      }>('/preventives');
      setPlans(res.plans);
      setCompliance(res.compliancePercent);
      setOverdueCount(res.overdueCount);
      setMergeWindowDays(res.mergeWindowDays);
      setMergeGroups(res.mergeGroups || []);
      setMergeHistory(res.mergeHistory || []);
      setTechnicians(res.technicians);
      setAssets(res.assets);
      setEquipmentTypes(res.equipmentTypes || []);
      setAreas(res.areas || []);
      setParts(res.parts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar planejadas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return plans.filter((p) => {
      if (assetFilter && String(p.assetId) !== assetFilter) return false;
      if (typeFilter && String(p.equipmentTypeId) !== typeFilter) return false;
      if (areaFilter && String(p.areaId) !== areaFilter) return false;
      if (respFilter && String(p.responsibleId) !== respFilter) return false;
      if (periodFilter === 'atrasadas' && !p.isOverdue) return false;
      if (periodFilter === '7d' && (p.diffDays < 0 || p.diffDays > 7)) return false;
      if (periodFilter === '30d' && (p.diffDays < 0 || p.diffDays > 30)) return false;
      if (q) {
        return (
          p.code.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          p.assetTag.toLowerCase().includes(q) ||
          p.assetName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [plans, assetFilter, typeFilter, areaFilter, respFilter, periodFilter, search]);

  const timelineByAsset = useMemo(() => {
    const map = new Map<number, { tag: string; name: string; areaName: string; items: PreventivePlanRow[] }>();
    for (const p of filtered) {
      const existing = map.get(p.assetId);
      if (existing) existing.items.push(p);
      else map.set(p.assetId, { tag: p.assetTag, name: p.assetName, areaName: p.areaName, items: [p] });
    }
    return Array.from(map.values());
  }, [filtered]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const tasks = form.tasksText
        .split('\n')
        .map((t) => t.trim())
        .filter(Boolean);
      const plannedParts = [];
      if (form.plannedPartId) {
        const part = parts.find((pt) => String(pt.id) === form.plannedPartId);
        if (part) {
          plannedParts.push({
            partId: part.id,
            partCode: part.code,
            description: part.description,
            quantity: Number(form.plannedPartQty || 1),
          });
        }
      }
      await apiRequest('/preventives', {
        method: 'POST',
        body: JSON.stringify({
          assetId: Number(form.assetId),
          title: form.title,
          routeType: form.routeType,
          frequencyKind: form.frequencyKind,
          frequencyType: form.frequencyKind === 'horas' ? 'horas' : 'dias',
          intervalValue: Number(form.intervalValue),
          leadDays: Number(form.leadDays),
          estimatedHours: Number(form.estimatedHours),
          teamName: form.teamName,
          firstExecutionAt: form.nextExecutionAt,
          nextExecutionAt: form.nextExecutionAt,
          rescheduleBase: form.rescheduleBase,
          responsibleId: form.responsibleId ? Number(form.responsibleId) : null,
          tasks,
          plannedParts,
        }),
      });
      setCreateOpen(false);
      setMessage('Plano preventivo cadastrado com próximas 6 execuções projetadas.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar plano.');
    }
  }

  async function handleGenerateOrders(planId?: number) {
    setMessage('');
    setError('');
    try {
      const res = await apiRequest<{ generatedCount: number }>('/preventives/generate', {
        method: 'POST',
        body: JSON.stringify(planId ? { planId } : {}),
      });
      setMessage(
        res.generatedCount > 0
          ? `${res.generatedCount} Ordem(ns) de Serviço preventiva(s) gerada(s)!`
          : 'Nenhuma preventiva pendente de geração na janela atual.',
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar OS preventivas.');
    }
  }

  async function handleMerge(
    group: DetectedMergeGroup,
    mode: 'mais_cedo' | 'mais_tarde' | 'especifica',
  ) {
    setError('');
    setMessage('');
    const customDate = customDateByPair[group.pairKey];
    if (mode === 'especifica' && !customDate) {
      setError('Escolha uma data específica antes de confirmar o agrupamento.');
      return;
    }
    setMergeBusyPair(group.pairKey);
    try {
      const res = await apiRequest<{ workOrder: { code: string }; targetDate: string }>(
        '/preventives/merge',
        {
          method: 'POST',
          body: JSON.stringify({
            planIds: group.plans.map((p) => p.id),
            mode,
            customDate: mode === 'especifica' ? customDate : undefined,
          }),
        },
      );
      setMessage(
        `Preventivas agrupadas com sucesso na OS ${res.workOrder.code} para ${formatDateBR(res.targetDate)} (checklist deduplicado e notificação enviada no sistema).`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao agrupar preventivas.');
    } finally {
      setMergeBusyPair(null);
    }
  }

  async function handleDismissMerge(group: DetectedMergeGroup) {
    setError('');
    setMergeBusyPair(group.pairKey);
    try {
      await apiRequest('/preventives/dismiss-merge', {
        method: 'POST',
        body: JSON.stringify({
          pairKey: group.pairKey,
          assetId: group.assetId,
          planIds: group.plans.map((p) => p.id),
        }),
      });
      setMessage(`Planos de ${group.assetTag} mantidos separados.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao dispensar sugestão.');
    } finally {
      setMergeBusyPair(null);
    }
  }

  async function handleDelete(id: number) {
    await apiRequest(`/preventives/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date('2026-12-14T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });

  const monthDays = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);

  return (
    <div className="space-y-4">
      {learningEnabled && <LearningIntervalPanel />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Planos Ativos</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-slate-900">{plans.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Cumprimento do Plano</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-700">{compliance.toFixed(1)}%</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Planos Atrasados</p>
          <p className={`mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums ${overdueCount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            {overdueCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Sugestões de Agrupamento ({mergeWindowDays}d)</p>
          <p className={`mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums ${mergeGroups.length > 0 ? 'text-amber-700' : 'text-slate-700'}`}>
            {mergeGroups.length}
          </p>
        </div>
      </div>

      {/* Banner de alerta de preventivas próximas para juntar */}
      {mergeGroups.length > 0 && (
        <div className="space-y-3">
          {mergeGroups.map((group) => {
            const busy = mergeBusyPair === group.pairKey;
            return (
              <div
                key={group.pairKey}
                className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <GitMerge className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-amber-950">
                        Preventivas próximas detectadas · {group.assetTag} — {group.assetName}
                      </p>
                      <p className="text-xs text-amber-900 mt-0.5">{group.message}</p>
                      <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-amber-900">
                        {group.plans.map((gp) => (
                          <span key={gp.id} className="rounded border border-amber-300 bg-white px-2 py-0.5 font-mono">
                            {gp.code} ({gp.frequencyLabel}) · {formatDateBR(gp.nextExecutionAt)} · {gp.estimatedHours}h
                          </span>
                        ))}
                        <span className="font-semibold">
                          Total combinado: {group.totalEstimatedHours}h · {group.combinedTasks.length} tarefas únicas · {group.combinedParts.length} peça(s)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {permission.edit && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleMerge(group, 'mais_cedo')}
                      className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      Juntar na mais cedo ({formatDateBR(group.earliestDate)})
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleMerge(group, 'mais_tarde')}
                      className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Juntar na mais tarde ({formatDateBR(group.latestDate)})
                    </button>
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="date"
                        aria-label={`Data específica para agrupar ${group.assetTag}`}
                        value={customDateByPair[group.pairKey] || ''}
                        onChange={(e) =>
                          setCustomDateByPair((prev) => ({ ...prev, [group.pairKey]: e.target.value }))
                        }
                        className="rounded-md border border-amber-400 bg-white px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleMerge(group, 'especifica')}
                        className="rounded-md border border-amber-700 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                      >
                        Data específica
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDismissMerge(group)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      Manter separadas
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Barra de visualização */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setViewMode('lista')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'lista' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <List className="h-3.5 w-3.5" /> Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendario_semanal')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'calendario_semanal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" /> Semanal
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendario_mensal')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'calendario_mensal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" /> Mensal
          </button>
          <button
            type="button"
            onClick={() => setViewMode('timeline')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'timeline' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Linha do Tempo
          </button>
          <button
            type="button"
            onClick={() => setViewMode('historico')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'historico' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Histórico ({mergeHistory.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {permission.approve && (
            <button
              type="button"
              onClick={() => handleGenerateOrders()}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-600 bg-white px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
            >
              <Play className="h-3.5 w-3.5" /> Gerar OS Programadas
            </button>
          )}
          {permission.create && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> Novo Plano
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {message}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      )}

      {/* Filtros compartilhados (exceto histórico) */}
      {viewMode !== 'historico' && (
        <TableToolbar search={search} onSearchChange={setSearch} searchPlaceholder="Buscar plano, TAG ou equipamento...">
          <select aria-label="Filtrar por equipamento" value={assetFilter} onChange={(e) => setAssetFilter(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
            <option value="">Todos equipamentos</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>)}
          </select>
          <select aria-label="Filtrar por tipo" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
            <option value="">Todos os tipos</option>
            {equipmentTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select aria-label="Filtrar por área" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
            <option value="">Todas as áreas</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select aria-label="Filtrar por responsável" value={respFilter} onChange={(e) => setRespFilter(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
            <option value="">Todos responsáveis</option>
            {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select aria-label="Filtrar por período" value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)} className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700">
            <option value="todos">Todo o período</option>
            <option value="atrasadas">Atrasadas</option>
            <option value="7d">Próximos 7 dias</option>
            <option value="30d">Próximos 30 dias</option>
          </select>
        </TableToolbar>
      )}

      {viewMode === 'calendario_semanal' ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const dayPlans = filtered.filter((p) => (p.upcomingExecutions || [p.nextExecutionAt]).includes(day));
            return (
              <div key={day} className="rounded-lg border border-slate-200 bg-white p-3 min-h-[190px]">
                <p className="font-mono text-xs font-bold text-slate-800 border-b border-slate-200 pb-1.5 mb-2">
                  {formatDateBR(day)}
                </p>
                {dayPlans.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Sem preventivas</p>
                ) : (
                  <div className="space-y-1.5">
                    {dayPlans.map((p) => {
                      const fm = FREQUENCY_KIND_META[p.frequencyKind || 'mensal'];
                      return (
                        <div key={p.id} className={`rounded border p-2 text-xs ${fm.calendarClass}`}>
                          <p className="font-mono font-bold">{p.code}</p>
                          <p className="font-medium truncate">{p.assetTag}</p>
                          <p className="text-[10px] truncate">{fm.label} · {p.title}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === 'calendario_mensal' ? (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Calendário Mensal · Dezembro / 2026</h3>
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {(['semanal', 'quinzenal', 'mensal', 'trimestral'] as PreventiveFrequencyKind[]).map((fk) => (
                <span key={fk} className={`rounded border px-1.5 py-0.5 font-semibold ${FREQUENCY_KIND_META[fk].badgeClass}`}>
                  {FREQUENCY_KIND_META[fk].label}
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
            {monthDays.map((day) => {
              const dayPlans = filtered.filter((p) => (p.upcomingExecutions || [p.nextExecutionAt]).includes(day));
              return (
                <div key={day} className="rounded border border-slate-200 p-2 min-h-[88px] bg-slate-50/50">
                  <span className="font-mono text-[11px] font-semibold text-slate-600">{day.slice(8)}/12</span>
                  <div className="mt-1 space-y-1">
                    {dayPlans.map((p) => {
                      const fm = FREQUENCY_KIND_META[p.frequencyKind || 'mensal'];
                      return (
                        <div key={p.id} className={`rounded border px-1.5 py-0.5 text-[10px] font-medium truncate ${fm.calendarClass}`}>
                          {p.code} · {p.assetTag}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'timeline' ? (
        <div className="space-y-3">
          {timelineByAsset.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Nenhum equipamento com planos para os filtros atuais.
            </div>
          ) : (
            timelineByAsset.map((group) => (
              <div key={group.tag} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <span className="font-mono text-xs font-bold text-blue-700">{group.tag}</span>
                    <span className="ml-2 text-sm font-semibold text-slate-900">{group.name}</span>
                    <span className="ml-2 text-xs text-slate-500">· {group.areaName}</span>
                  </div>
                  <span className="text-xs text-slate-500">{group.items.length} plano(s)</span>
                </div>
                <div className="space-y-2">
                  {group.items.map((p) => {
                    const fm = FREQUENCY_KIND_META[p.frequencyKind || 'mensal'];
                    return (
                      <div key={p.id} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`rounded border px-2 py-0.5 font-semibold shrink-0 ${fm.badgeClass}`}>
                          {fm.label}
                        </span>
                        <span className="font-mono font-semibold text-slate-800">{p.code}</span>
                        <span className="text-slate-700 truncate max-w-[220px]">{p.title}</span>
                        <div className="flex flex-wrap gap-1 ml-auto">
                          {(p.upcomingExecutions || [p.nextExecutionAt]).slice(0, 6).map((dt, idx) => (
                            <span
                              key={`${p.id}-${dt}-${idx}`}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                                idx === 0 && p.isOverdue
                                  ? 'border-red-300 bg-red-50 text-red-700 font-bold'
                                  : idx === 0
                                    ? 'border-blue-300 bg-blue-50 text-blue-800 font-semibold'
                                    : 'border-slate-200 bg-slate-50 text-slate-600'
                              }`}
                            >
                              {formatDateBR(dt)}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      ) : viewMode === 'historico' ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Data do Agrupamento</th>
                  <th className="px-3 py-2.5">Equipamento</th>
                  <th className="px-3 py-2.5">Planos Agrupados</th>
                  <th className="px-3 py-2.5">Data Unificada</th>
                  <th className="px-3 py-2.5">OS Gerada</th>
                  <th className="px-3 py-2.5">Responsável</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mergeHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Nenhum agrupamento registrado até o momento.
                    </td>
                  </tr>
                ) : (
                  mergeHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50 text-xs">
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{formatDateTimeBR(h.createdAt)}</td>
                      <td className="px-3 py-2.5"><strong className="font-mono">{h.assetTag}</strong> · {h.assetName}</td>
                      <td className="px-3 py-2.5 font-mono text-blue-700">{h.planCodes.join(' + ')}</td>
                      <td className="px-3 py-2.5 font-mono">{formatDateBR(h.targetDate)} <span className="text-slate-500">({h.mode.replace('_', ' ')})</span></td>
                      <td className="px-3 py-2.5 font-mono font-bold text-emerald-700">{h.workOrderCode}</td>
                      <td className="px-3 py-2.5 text-slate-700">{h.mergedByName}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Código</th>
                  <th className="px-3 py-2.5">Equipamento / Área</th>
                  <th className="px-3 py-2.5">Plano / Reagendamento</th>
                  <th className="px-3 py-2.5">Frequência</th>
                  <th className="px-3 py-2.5">Próximas Execuções (6)</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">Carregando planejadas...</td></tr>
                ) : filtered.map((p) => {
                  const fm = FREQUENCY_KIND_META[p.frequencyKind || 'mensal'];
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-700">{p.code}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-xs font-semibold text-slate-900">{p.assetTag}</p>
                        <p className="text-xs text-slate-500 truncate max-w-[160px]">{p.assetName}</p>
                        <p className="text-[11px] text-slate-400">{p.areaName} · {p.equipmentTypeName}</p>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <p className="text-xs font-medium text-slate-900">{p.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.estimatedHours || 2}h · Resp.: {p.responsibleName} · Base: {p.rescheduleBase === 'real' ? 'Data Real' : 'Programada'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${fm.badgeClass}`}>
                          {p.frequencyLabel || fm.label}
                        </span>
                        <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {p.intervalValue} {p.frequencyType}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1 max-w-[260px]">
                          {(p.upcomingExecutions || [p.nextExecutionAt]).slice(0, 6).map((dt, idx) => (
                            <span
                              key={`${p.id}-${dt}-${idx}`}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                                idx === 0 ? 'border-blue-300 bg-blue-50 text-blue-800 font-semibold' : 'border-slate-200 bg-slate-50 text-slate-600'
                              }`}
                            >
                              {formatDateBR(dt)}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {p.isOverdue ? (
                          <span className="inline-block rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 whitespace-nowrap">
                            Atrasada ({Math.abs(p.diffDays)}d)
                          </span>
                        ) : p.isDueSoon ? (
                          <span className="inline-block rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                            Em {p.diffDays}d
                          </span>
                        ) : (
                          <span className="inline-block rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
                            Em dia
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {permission.approve && (
                            <button
                              type="button"
                              onClick={() => handleGenerateOrders(p.id)}
                              className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                            >
                              Gerar OS
                            </button>
                          )}
                          {permission.delete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(p.id)}
                              aria-label={`Excluir ${p.code}`}
                              className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Novo Plano */}
      <Modal open={createOpen} title="Novo Plano Preventivo / Planejada" onClose={() => setCreateOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="prev-asset" className="block text-xs font-semibold text-slate-700">Equipamento *</label>
              <select
                id="prev-asset"
                required
                value={form.assetId}
                onChange={(e) => setForm({ ...form, assetId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Selecione...</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prev-title" className="block text-xs font-semibold text-slate-700">Título do Plano *</label>
              <input
                id="prev-title"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="prev-fk" className="block text-xs font-semibold text-slate-700">Frequência</label>
              <select
                id="prev-fk"
                value={form.frequencyKind}
                onChange={(e) => {
                  const fk = e.target.value as PreventiveFrequencyKind;
                  setForm({
                    ...form,
                    frequencyKind: fk,
                    intervalValue: FREQUENCY_KIND_META[fk].defaultDays,
                  });
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              >
                {FREQ_OPTIONS.map((fk) => (
                  <option key={fk} value={fk}>{FREQUENCY_KIND_META[fk].label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prev-int" className="block text-xs font-semibold text-slate-700">Intervalo</label>
              <input
                id="prev-int"
                type="number"
                min="1"
                value={form.intervalValue}
                onChange={(e) => setForm({ ...form, intervalValue: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="prev-next" className="block text-xs font-semibold text-slate-700">1ª / Próx. Data</label>
              <input
                id="prev-next"
                type="date"
                required
                value={form.nextExecutionAt}
                onChange={(e) => setForm({ ...form, nextExecutionAt: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="prev-hours" className="block text-xs font-semibold text-slate-700">Horas Est.</label>
              <input
                id="prev-hours"
                type="number"
                step="0.5"
                min="0.5"
                value={form.estimatedHours}
                onChange={(e) => setForm({ ...form, estimatedHours: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="prev-resp" className="block text-xs font-semibold text-slate-700">Técnico Responsável</label>
              <select
                id="prev-resp"
                value={form.responsibleId}
                onChange={(e) => setForm({ ...form, responsibleId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="">A definir</option>
                {technicians.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prev-team" className="block text-xs font-semibold text-slate-700">Equipe</label>
              <input
                id="prev-team"
                value={form.teamName}
                onChange={(e) => setForm({ ...form, teamName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="prev-resched" className="block text-xs font-semibold text-slate-700">Reagendamento</label>
              <select
                id="prev-resched"
                value={form.rescheduleBase}
                onChange={(e) => setForm({ ...form, rescheduleBase: e.target.value as 'programada' | 'real' })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="programada">Pela data programada</option>
                <option value="real">Pela data real concluída</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="prev-part" className="block text-xs font-semibold text-slate-700">Peça Prevista (opcional)</label>
              <select
                id="prev-part"
                value={form.plannedPartId}
                onChange={(e) => setForm({ ...form, plannedPartId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="">Nenhuma peça selecionada</option>
                {parts.map((pt) => (
                  <option key={pt.id} value={pt.id}>{pt.code} — {pt.description}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prev-part-qty" className="block text-xs font-semibold text-slate-700">Qtd.</label>
              <input
                id="prev-part-qty"
                type="number"
                min="1"
                value={form.plannedPartQty}
                onChange={(e) => setForm({ ...form, plannedPartQty: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-xs tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prev-tasks" className="block text-xs font-semibold text-slate-700">Checklist (1 tarefa por linha)</label>
            <textarea
              id="prev-tasks"
              rows={3}
              value={form.tasksText}
              onChange={(e) => setForm({ ...form, tasksText: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar Plano</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
