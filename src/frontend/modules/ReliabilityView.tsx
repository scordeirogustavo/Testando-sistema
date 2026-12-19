import React, { useEffect, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal } from '../components/DataTableControls.tsx';
import { exportToCsv, formatCurrencyBRL, formatDateBR, type ModulePermission } from '../types.ts';

interface ReliabilityData {
  summary: {
    mtbf: number;
    mttr: number;
    availabilityPercent: number;
    preventiveCompliancePercent: number;
    emergencyCorrectivePercent: number;
    backlogHours: number;
    backlogCount: number;
    backlogAvgAgeDays: number;
    failureCount: number;
  };
  byAsset: Array<{
    assetId: number;
    tag: string;
    name: string;
    areaName: string;
    mtbf: number;
    mttr: number;
    availabilityPercent: number;
    failureCount: number;
    totalRepairHours: number;
    totalCost: number;
  }>;
  causePareto: Array<{ cause: string; count: number }>;
  analyses: Array<{
    id: number;
    code: string;
    assetTag: string;
    assetName: string;
    workOrderCode: string | null;
    responsibleName: string;
    problemStatement: string;
    whys: string[];
    actionPlans: Array<{ id: string; action: string; owner: string; dueDate: string; status: string }>;
    status: string;
  }>;
  areas: Array<{ id: number; name: string }>;
  assets: Array<{ id: number; tag: string; name: string }>;
}

export function ReliabilityView({ permission }: { permission: ModulePermission }) {
  const [data, setData] = useState<ReliabilityData | null>(null);
  const [panel, setPanel] = useState<any>(null);
  const [areaId, setAreaId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    assetId: '',
    problemStatement: '',
    why1: '',
    why2: '',
    why3: '',
    why4: '',
    why5: '',
    actionText: '',
    actionOwner: '',
    actionDue: '2026-12-28',
  });

  async function loadData() {
    const params = new URLSearchParams();
    if (areaId) params.set('areaId', areaId);
    if (assetId) params.set('assetId', assetId);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const res = await apiRequest<ReliabilityData>(`/reliability?${params.toString()}`);
    setData(res);
    setPanel(await apiRequest<any>('/reliability/panel').catch(() => null));
  }

  useEffect(() => {
    loadData();
  }, [areaId, assetId, startDate, endDate]);

  async function handleCreateAnalysis(e: React.FormEvent) {
    e.preventDefault();
    const whys = [form.why1, form.why2, form.why3, form.why4, form.why5].filter((w) => w.trim());
    const actionPlans = form.actionText.trim()
      ? [{ id: `act-${Date.now()}`, action: form.actionText, owner: form.actionOwner || 'PCM', dueDate: form.actionDue, status: 'pendente' }]
      : [];
    await apiRequest('/reliability/analyses', {
      method: 'POST',
      body: JSON.stringify({
        assetId: Number(form.assetId),
        problemStatement: form.problemStatement,
        whys,
        actionPlans,
      }),
    });
    setModalOpen(false);
    await loadData();
  }

  function handleExportCsv() {
    if (!data) return;
    exportToCsv(
      'Disponzo_Indicadores_Confiabilidade.csv',
      ['TAG', 'Equipamento', 'Área', 'Falhas', 'MTBF (h)', 'MTTR (h)', 'Disponibilidade (%)', 'Custo Total (R$)'],
      data.byAsset.map((r) => [
        r.tag,
        r.name,
        r.areaName,
        r.failureCount,
        r.mtbf.toFixed(1),
        r.mttr.toFixed(2),
        r.availabilityPercent.toFixed(2),
        r.totalCost.toFixed(2),
      ]),
    );
  }

  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Calculando indicadores de confiabilidade...</div>;

  return (
    <div className="space-y-5">
      {/* Filtros & Exportação */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="rel-area" className="block text-xs font-semibold text-slate-600">Área</label>
            <select id="rel-area" value={areaId} onChange={(e) => setAreaId(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs">
              <option value="">Todas as áreas</option>
              {data.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="rel-asset" className="block text-xs font-semibold text-slate-600">Equipamento</label>
            <select id="rel-asset" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs">
              <option value="">Todos os equipamentos</option>
              {data.assets.map((a) => <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="rel-start" className="block text-xs font-semibold text-slate-600">De</label>
            <input id="rel-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
          </div>
          <div>
            <label htmlFor="rel-end" className="block text-xs font-semibold text-slate-600">Até</label>
            <input id="rel-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
          </div>
        </div>

        <div className="flex items-center gap-2 no-print">
          <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Download className="h-3.5 w-3.5" /> Exportar Excel / CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <Printer className="h-3.5 w-3.5" /> Exportar PDF
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">MTBF</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums">{data.summary.mtbf.toFixed(1)} h</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">MTTR</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums">{data.summary.mttr.toFixed(2)} h</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Disponibilidade</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">{data.summary.availabilityPercent.toFixed(2)}%</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Backlog (Qtd)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums">{data.summary.backlogCount} OS</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Backlog (Horas)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-blue-700">{data.summary.backlogHours.toFixed(1)} h</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Idade Média Backlog</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums">{data.summary.backlogAvgAgeDays.toFixed(1)} d</p>
        </div>
      </div>

      {/* Tabela por Equipamento + Pareto de Causas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">MTBF, MTTR, Disponibilidade e Custo por Equipamento</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="px-3 py-2">TAG</th>
                  <th className="px-3 py-2">Equipamento</th>
                  <th className="px-3 py-2 text-right">Falhas</th>
                  <th className="px-3 py-2 text-right">MTBF</th>
                  <th className="px-3 py-2 text-right">MTTR</th>
                  <th className="px-3 py-2 text-right">Disp.</th>
                  <th className="px-3 py-2 text-right">Custo Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.byAsset.map((row) => (
                  <tr key={row.assetId} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-semibold text-blue-700">{row.tag}</td>
                    <td className="px-3 py-2 text-slate-800 truncate max-w-[180px]">{row.name}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{row.failureCount}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{row.mtbf.toFixed(1)}h</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{row.mttr.toFixed(2)}h</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {row.availabilityPercent.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                      {formatCurrencyBRL(row.totalCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Pareto de Causas Raiz</h3>
          <div className="space-y-2.5">
            {data.causePareto.map((c) => (
              <div key={c.cause} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-700 truncate pr-2">{c.cause}</span>
                  <span className="font-mono font-semibold tabular-nums">{c.count}</span>
                </div>
                <div className="h-1.5 rounded bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-600"
                    style={{ width: `${Math.min(100, (c.count / (data.causePareto[0]?.count || 1)) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {panel && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div><h3 className="text-base font-semibold text-slate-900">Confiabilidade por equipamento</h3>
          <p className="text-xs text-slate-500">Parada, aderência às preventivas, reagendamentos e falhas por código, calculados dos dados reais.</p></div>
          {panel.criticalRecurring?.length > 0 && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <strong>Equipamentos críticos recorrentes:</strong> {panel.criticalRecurring.map((a:any)=>`${a.tag} (${a.failuresLast90Days} corretivas/90d)`).join(', ')}
          </div>}
          <div className="overflow-x-auto"><table className="w-full min-w-[52rem] text-left text-xs">
            <thead className="bg-slate-50"><tr><th className="px-3 py-2">TAG</th><th className="px-3 py-2">Parada</th><th className="px-3 py-2">Aderência</th><th className="px-3 py-2">Reagend.</th><th className="px-3 py-2">Falhas por código</th></tr></thead>
            <tbody className="divide-y">{panel.byAsset.map((a:any)=><tr key={a.assetId}><td className="px-3 py-2 font-mono font-semibold">{a.tag}</td><td className="px-3 py-2">{a.downtimeHours} h</td><td className="px-3 py-2">{a.adherencePercent}%</td><td className="px-3 py-2">{a.rescheduled}</td><td className="px-3 py-2">{Object.entries(a.failuresByCode).map(([k,v])=>`${k}: ${v}`).join(' · ') || '—'}</td></tr>)}</tbody>
          </table></div>
          <p className="text-xs text-slate-600"><strong>Falhas por código:</strong> {panel.failuresByCode.map((f:any)=>`${f.code}: ${f.count}`).join(' · ') || 'sem códigos registrados'}</p>
        </section>
      )}
      {/* Análise de Falhas: 5 Porquês e Planos de Ação */}
      <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Análise Estruturada de Falhas (5 Porquês e Planos de Ação)</h3>
            <p className="text-xs text-slate-500">Investigação de causa raiz para eliminação definitiva de falhas crônicas</p>
          </div>
          {permission.create && (
            <button type="button" onClick={() => setModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 no-print">
              <Plus className="h-4 w-4" /> Nova Análise 5 Porquês
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.analyses.map((an) => (
            <div key={an.id} className="rounded-lg border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-blue-700">
                  {an.code} · {an.assetTag} {an.workOrderCode ? `(${an.workOrderCode})` : ''}
                </span>
                <span className="rounded border border-slate-200 px-2 py-0.5 text-xs capitalize text-slate-700">
                  {an.status.replace('_', ' ')}
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-900">{an.problemStatement}</p>
              <ol className="space-y-1 text-xs text-slate-700 list-decimal pl-4">
                {an.whys.map((w, idx) => <li key={idx}>{w}</li>)}
              </ol>
              {an.actionPlans.length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <p className="text-xs font-semibold text-slate-800 mb-1">Plano de Ação</p>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {an.actionPlans.map((act) => (
                      <li key={act.id} className="flex justify-between gap-2">
                        <span>• {act.action} ({act.owner})</span>
                        <span className="font-mono whitespace-nowrap">{formatDateBR(act.dueDate)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <Modal open={modalOpen} title="Nova Análise 5 Porquês e Plano de Ação" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreateAnalysis} className="space-y-3">
          <div>
            <label htmlFor="fa-asset" className="block text-xs font-semibold text-slate-700">Equipamento *</label>
            <select id="fa-asset" required value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {data.assets.map((a) => <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="fa-prob" className="block text-xs font-semibold text-slate-700">Declaração do Problema *</label>
            <input id="fa-prob" required value={form.problemStatement} onChange={(e) => setForm({ ...form, problemStatement: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="space-y-2">
            <input placeholder="1º Por quê?" value={form.why1} onChange={(e) => setForm({ ...form, why1: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <input placeholder="2º Por quê?" value={form.why2} onChange={(e) => setForm({ ...form, why2: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <input placeholder="3º Por quê?" value={form.why3} onChange={(e) => setForm({ ...form, why3: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <input placeholder="4º Por quê?" value={form.why4} onChange={(e) => setForm({ ...form, why4: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <input placeholder="5º Por quê (Causa Raiz)?" value={form.why5} onChange={(e) => setForm({ ...form, why5: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200">
            <input placeholder="Ação corretiva/bloqueio" value={form.actionText} onChange={(e) => setForm({ ...form, actionText: e.target.value })} className="sm:col-span-2 rounded border border-slate-300 px-3 py-1.5 text-xs" />
            <input type="date" value={form.actionDue} onChange={(e) => setForm({ ...form, actionDue: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar Análise</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
