import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  DollarSign,
  PackageX,
  Wrench,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  HorizontalBarList,
  MonthlyTrendChart,
  ParetoChart,
  VerticalBarChart,
} from '../components/Charts.tsx';
import {
  ASSET_STATUS_LABELS,
  formatCurrencyBRL,
  formatDateBR,
  type DetectedMergeGroup,
  type ModuleKey,
} from '../types.ts';

interface DashboardData {
  cards: {
    openOrders: number;
    overdueOrders: number;
    weeklyPreventives: number;
    stoppedMachinesNow: number;
    monthlyCost: number;
    backlogHours: number;
  };
  charts: {
    ordersByType: Array<{ key: string; label: string; count: number }>;
    ordersByStatus: Array<{ key: string; label: string; count: number }>;
    failurePareto: Array<{ label: string; count: number; cumulativePercent: number }>;
    costByArea: Array<{ areaName: string; totalCost: number; ordersCount: number }>;
    monthlyTrend: Array<{
      key: string;
      label: string;
      breakdowns: number;
      preventives: number;
      totalCost: number;
    }>;
  };
  indicators: {
    mtbf: number;
    mttr: number;
    availabilityPercent: number;
    preventiveCompliancePercent: number;
    emergencyCorrectivePercent: number;
  };
  badActors: Array<{
    id: number;
    tag: string;
    name: string;
    areaName: string;
    status: string;
    criticality: string;
    failuresCount: number;
    totalDowntime: number;
    totalCost: number;
  }>;
  mergeGroups?: DetectedMergeGroup[];
  alerts: {
    duePreventives: Array<{
      id: number;
      code: string;
      title: string;
      assetTag: string;
      nextExecutionAt: string;
      isOverdue: boolean;
    }>;
    belowMinParts: Array<{
      id: number;
      code: string;
      description: string;
      balance: number;
      minStock: number;
      unit: string;
    }>;
    expiringCertifications: Array<{
      id: number;
      code: string;
      name: string;
      technicianName: string;
      expiresAt: string;
      expired: boolean;
    }>;
    unassignedOrders: Array<{
      id: number;
      code: string;
      description: string;
      assetTag: string;
      priority: string;
    }>;
  };
}

export function DashboardView({ onNavigate }: { onNavigate: (mod: ModuleKey) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<DashboardData>('/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao carregar dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-lg border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-lg border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error || 'Não foi possível carregar os indicadores do painel.'}
      </div>
    );
  }

  const kpis = [
    {
      label: 'OS Abertas',
      value: String(data.cards.openOrders),
      sub: 'Em carteira ativa',
      icon: Wrench,
      tone: 'text-blue-700',
      mod: 'ordens_servico' as ModuleKey,
    },
    {
      label: 'OS Atrasadas',
      value: String(data.cards.overdueOrders),
      sub: 'Prazo vencido',
      icon: Clock,
      tone: data.cards.overdueOrders > 0 ? 'text-red-600' : 'text-emerald-600',
      mod: 'ordens_servico' as ModuleKey,
    },
    {
      label: 'Preventivas da Semana',
      value: String(data.cards.weeklyPreventives),
      sub: 'Vencidas + próximos 7d',
      icon: CalendarClock,
      tone: 'text-amber-600',
      mod: 'preventivas' as ModuleKey,
    },
    {
      label: 'Máquinas Paradas Agora',
      value: String(data.cards.stoppedMachinesNow),
      sub: 'Paradas / Em manutenção',
      icon: AlertTriangle,
      tone: data.cards.stoppedMachinesNow > 0 ? 'text-red-600' : 'text-emerald-600',
      mod: 'ativos' as ModuleKey,
    },
    {
      label: 'Custo do Mês',
      value: formatCurrencyBRL(data.cards.monthlyCost),
      sub: 'Mão de obra + peças',
      icon: DollarSign,
      tone: 'text-slate-900',
      mod: 'indicadores' as ModuleKey,
    },
    {
      label: 'Backlog em Horas',
      value: `${data.cards.backlogHours.toFixed(1)} h`,
      sub: 'Carga estimada aberta',
      icon: Activity,
      tone: 'text-blue-700',
      mod: 'ordens_servico' as ModuleKey,
    },
  ];

  const statusColors: Record<string, string> = {
    aberta: '#64748B',
    planejada: '#2563EB',
    programada: '#4F46E5',
    em_execucao: '#D97706',
    pausada: '#EA580C',
    aguardando_peca: '#DC2626',
    aguardando_terceiro: '#7C3AED',
    concluida: '#16A34A',
    cancelada: '#94A3B8',
  };

  return (
    <div className="space-y-6">
      {/* Alerta destacado de preventivas próximas que podem ser juntadas */}
      {data.mergeGroups && data.mergeGroups.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CalendarClock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900">
              <p className="text-sm font-semibold">
                {data.mergeGroups.length} equipamento(s) com preventivas próximas que podem ser juntadas em uma única parada
              </p>
              <p className="mt-0.5">
                {data.mergeGroups
                  .map(
                    (g) =>
                      `${g.assetTag} (${g.plans.map((p) => p.code).join(' + ')} · intervalo de ${g.gapDays}d)`,
                  )
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('preventivas')}
            className="rounded-md bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
          >
            Revisar e Juntar em Planejadas
          </button>
        </div>
      )}

      {/* 6 Cards Principais */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.mod)}
              className="min-w-0 text-left rounded-lg border border-slate-200 bg-white p-3 sm:p-4 hover:border-blue-300 transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>{kpi.label}</span>
                <Icon className={`h-4 w-4 shrink-0 ${kpi.tone}`} />
              </div>
              <p className={`mt-2 font-mono text-lg 2xl:text-xl tracking-tight font-bold tabular-nums ${kpi.tone}`}>
                {kpi.value}
              </p>
              <p className="mt-1 text-xs text-slate-500">{kpi.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Faixa de Indicadores de Confiabilidade */}
      <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-5">
        <div>
          <p className="text-xs font-medium text-slate-500">MTBF (Tempo Médio Entre Falhas)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {data.indicators.mtbf.toFixed(1)} h
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">MTTR (Tempo Médio de Reparo)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {data.indicators.mttr.toFixed(2)} h
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Disponibilidade Inerente</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">
            {data.indicators.availabilityPercent.toFixed(2)}%
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Cumprimento de Preventivas</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700">
            {data.indicators.preventiveCompliancePercent.toFixed(1)}%
          </p>
        </div>
        <div className="col-span-2 md:col-span-1">
          <p className="text-xs font-medium text-slate-500">% Corretiva Emergencial</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              data.indicators.emergencyCorrectivePercent > 35 ? 'text-red-600' : 'text-amber-700'
            }`}
          >
            {data.indicators.emergencyCorrectivePercent.toFixed(1)}%
          </p>
        </div>
      </div>

      {/* Gráficos principais */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Ordens de Serviço por Tipo</h3>
          <p className="text-xs text-slate-500 mb-3">Distribuição da carteira de manutenção</p>
          <VerticalBarChart
            data={data.charts.ordersByType.map((d) => ({ label: d.label, value: d.count }))}
            barColor="#2563EB"
          />
        </section>

        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Ordens de Serviço por Status</h3>
          <p className="text-xs text-slate-500 mb-3">Situação atual do fluxo operacional</p>
          <HorizontalBarList data={data.charts.ordersByStatus} colorMap={statusColors} />
        </section>

        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Pareto de Falhas (Modos de Falha)</h3>
          <p className="text-xs text-slate-500 mb-3">Principais causas de intervenções corretivas</p>
          <ParetoChart data={data.charts.failurePareto} />
        </section>

        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Custo de Manutenção por Área</h3>
          <p className="text-xs text-slate-500 mb-3">Distribuição acumulada por área produtiva</p>
          <VerticalBarChart
            data={data.charts.costByArea.map((a) => ({
              label: a.areaName,
              value: a.totalCost,
              subLabel: `${a.ordersCount} OS`,
            }))}
            valueFormatter={(v) => formatCurrencyBRL(v)}
            barColor="#0F172A"
          />
        </section>
      </div>

      {/* Evolução Mensal + Bad Actors */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-base font-semibold text-slate-900">Evolução Mensal de Quebras</h3>
          <p className="text-xs text-slate-500 mb-2">
            Comparativo entre corretivas, preventivas e custo mensal
          </p>
          <MonthlyTrendChart data={data.charts.monthlyTrend} />
        </section>

        <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Equipamentos Críticos (Bad Actors)
              </h3>
              <p className="text-xs text-slate-500">
                Máquinas com maior tempo parado e maior custo de manutenção
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('ativos')}
              className="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap"
            >
              Ver todos os ativos
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2 pr-3">TAG</th>
                  <th className="py-2 pr-3">Equipamento</th>
                  <th className="py-2 pr-3">Área</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3 text-right">Falhas</th>
                  <th className="py-2 pr-3 text-right">Parada</th>
                  <th className="py-2 text-right">Custo Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.badActors.map((eq) => {
                  const st = ASSET_STATUS_LABELS[eq.status] || ASSET_STATUS_LABELS.operando;
                  return (
                    <tr key={eq.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {eq.tag}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-800 max-w-[200px] truncate">
                        {eq.name}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600">{eq.areaName}</td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${st.color}`}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {eq.failuresCount}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {eq.totalDowntime.toFixed(1)} h
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatCurrencyBRL(eq.totalCost)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Central de Alertas Operacionais */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-slate-900">Preventivas Vencendo / Atrasadas</h4>
            <CalendarClock className="h-4 w-4 text-amber-600" />
          </div>
          {data.alerts.duePreventives.length === 0 ? (
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Nenhuma preventiva vencida.
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {data.alerts.duePreventives.slice(0, 4).map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1.5">
                  <div>
                    <span className="font-mono font-semibold text-slate-800">{p.code}</span> ·{' '}
                    <span className="text-slate-600">{p.assetTag}</span>
                    <p className="text-slate-500 truncate max-w-[170px]">{p.title}</p>
                  </div>
                  <span
                    className={`font-mono whitespace-nowrap font-semibold ${
                      p.isOverdue ? 'text-red-600' : 'text-amber-700'
                    }`}
                  >
                    {formatDateBR(p.nextExecutionAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => onNavigate('preventivas')}
            className="mt-3 text-xs font-semibold text-blue-600 hover:underline"
          >
            Abrir cronograma preventivo
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-slate-900">Estoque Abaixo do Mínimo</h4>
            <PackageX className="h-4 w-4 text-red-600" />
          </div>
          <ul className="space-y-2 text-xs">
            {data.alerts.belowMinParts.slice(0, 4).map((part) => (
              <li key={part.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <div className="truncate">
                  <span className="font-mono font-semibold text-slate-800">{part.code}</span>
                  <p className="text-slate-500 truncate">{part.description}</p>
                </div>
                <span className="font-mono tabular-nums font-semibold text-red-600 whitespace-nowrap">
                  {part.balance}/{part.minStock} {part.unit}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onNavigate('compras')}
            className="mt-3 text-xs font-semibold text-blue-600 hover:underline"
          >
            Gerar solicitação de compra ({data.alerts.belowMinParts.length} itens)
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-slate-900">Certificações / Calibrações</h4>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <ul className="space-y-2 text-xs">
            {data.alerts.expiringCertifications.slice(0, 4).map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1.5">
                <div className="truncate">
                  <span className="font-semibold text-slate-800">{c.code}</span> · {c.technicianName}
                  <p className="text-slate-500 truncate">{c.name}</p>
                </div>
                <span
                  className={`font-mono whitespace-nowrap font-semibold ${
                    c.expired ? 'text-red-600' : 'text-amber-700'
                  }`}
                >
                  {formatDateBR(c.expiresAt)}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => onNavigate('equipe')}
            className="mt-3 text-xs font-semibold text-blue-600 hover:underline"
          >
            Gerenciar certificações da equipe
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-slate-900">OS Sem Responsável</h4>
            <Wrench className="h-4 w-4 text-blue-600" />
          </div>
          {data.alerts.unassignedOrders.length === 0 ? (
            <p className="text-xs text-slate-500">Todas as OS abertas possuem técnico atribuído.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {data.alerts.unassignedOrders.slice(0, 4).map((wo) => (
                <li key={wo.id} className="border-b border-slate-100 pb-1.5">
                  <span className="font-mono font-semibold text-slate-800">{wo.code}</span> ·{' '}
                  <span className="text-slate-600">{wo.assetTag}</span>
                  <p className="text-slate-500 truncate">{wo.description}</p>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => onNavigate('ordens_servico')}
            className="mt-3 text-xs font-semibold text-blue-600 hover:underline"
          >
            Atribuir técnicos às OS
          </button>
        </div>
      </div>
    </div>
  );
}
