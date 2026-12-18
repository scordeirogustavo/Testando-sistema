import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Clock,
  Columns,
  List,
  Package,
  Plus,
  Printer,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal, PaginationBar, SortableTh, TableToolbar } from '../components/DataTableControls.tsx';
import { LearningCausePanel } from './LearningView.tsx';
import {
  formatCurrencyBRL,
  formatDateBR,
  PRIORITY_LABELS,
  WO_STATUS_LABELS,
  WO_TYPE_LABELS,
  type ModulePermission,
} from '../types.ts';

interface WorkOrderRow {
  id: number;
  code: string;
  assetId: number;
  assetTag: string;
  assetName: string;
  assetLocation: string;
  responsibleId: number | null;
  responsibleName: string;
  specialtyId: number | null;
  specialtyName: string;
  orderType: string;
  priority: string;
  status: string;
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
  checklist: Array<{ id: number; label: string; checked: boolean; evidencePhotoUrl: string }>;
  laborLogs: Array<{ id: number; technicianName: string; hours: number; calculatedCost: number; startedAt: string }>;
  partMoves: Array<{ id: number; partCode: string; partDescription: string; partUnit: string; movementType: string; quantity: number; unitCost: number }>;
}

const KANBAN_COLUMNS: Array<{ status: string; label: string }> = [
  { status: 'aberta', label: 'Aberta' },
  { status: 'planejada', label: 'Planejada' },
  { status: 'programada', label: 'Programada' },
  { status: 'em_execucao', label: 'Em Execução' },
  { status: 'pausada', label: 'Pausada' },
  { status: 'aguardando_peca', label: 'Aguard. Peça' },
  { status: 'aguardando_terceiro', label: 'Aguard. Terceiro' },
  { status: 'concluida', label: 'Concluída' },
];

export function WorkOrdersView({
  permission,
  learningEnabled = false,
}: {
  permission: ModulePermission;
  learningEnabled?: boolean;
}) {
  const [orders, setOrders] = useState<WorkOrderRow[]>([]);
  const [assets, setAssets] = useState<Array<{ id: number; tag: string; name: string; hierarchyLevel: string }>>([]);
  const [technicians, setTechnicians] = useState<Array<{ id: number; name: string; hourlyCost: number }>>([]);
  const [parts, setParts] = useState<Array<{ id: number; code: string; description: string; balance: number; unit: string; unitCost: number }>>([]);
  const [failureTypes, setFailureTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [failureCauses, setFailureCauses] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState<'lista' | 'kanban'>('lista');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sortKey, setSortKey] = useState('id');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    assetId: '',
    orderType: 'corretiva_planejada',
    priority: 'media',
    responsibleId: '',
    dueDate: '2026-12-20',
    estimatedHours: 2,
    description: '',
    symptom: '',
  });

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editDetail, setEditDetail] = useState({
    status: '',
    responsibleId: '',
    failureMode: '',
    rootCause: '',
    actionTaken: '',
    downtimeHours: 0,
    thirdPartyCost: 0,
    noPartsUsedConfirmed: false,
  });
  const [laborTechId, setLaborTechId] = useState('');
  const [laborHours, setLaborHours] = useState('1.5');
  const [issuePartId, setIssuePartId] = useState('');
  const [issueQty, setIssueQty] = useState('1');
  const [detailError, setDetailError] = useState('');
  const [draggingId, setDraggingId] = useState<number | null>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [woRes, assetRes, partsRes] = await Promise.all([
        apiRequest<{
          workOrders: WorkOrderRow[];
          technicians: Array<{ id: number; name: string; hourlyCost: number }>;
          failureTypes: Array<{ id: number; name: string }>;
          failureCauses: Array<{ id: number; name: string }>;
        }>('/work-orders'),
        apiRequest<{ assets: Array<{ id: number; tag: string; name: string; hierarchyLevel: string }> }>('/assets'),
        apiRequest<{ parts: Array<{ id: number; code: string; description: string; balance: number; unit: string; unitCost: number }> }>('/parts'),
      ]);
      setOrders(woRes.workOrders);
      setTechnicians(woRes.technicians);
      setFailureTypes(woRes.failureTypes);
      setFailureCauses(woRes.failureCauses);
      setAssets(assetRes.assets.filter((a) => a.hierarchyLevel === 'maquina' || a.hierarchyLevel === 'componente'));
      setParts(partsRes.parts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar ordens de serviço.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedId) || null,
    [orders, selectedId],
  );

  function openDetail(wo: WorkOrderRow) {
    setSelectedId(wo.id);
    setEditDetail({
      status: wo.status,
      responsibleId: wo.responsibleId ? String(wo.responsibleId) : '',
      failureMode: wo.failureMode || '',
      rootCause: wo.rootCause || '',
      actionTaken: wo.actionTaken || '',
      downtimeHours: wo.downtimeHours || 0,
      thirdPartyCost: wo.thirdPartyCost || 0,
      noPartsUsedConfirmed: Boolean(wo.noPartsUsedConfirmed),
    });
    setLaborTechId(wo.responsibleId ? String(wo.responsibleId) : String(technicians[0]?.id || ''));
    setDetailError('');
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return orders
      .filter((w) => {
        if (statusFilter && w.status !== statusFilter) return false;
        if (typeFilter && w.orderType !== typeFilter) return false;
        if (q) {
          return (
            w.code.toLowerCase().includes(q) ||
            w.assetTag.toLowerCase().includes(q) ||
            w.description.toLowerCase().includes(q) ||
            w.responsibleName.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const av = a[sortKey as keyof WorkOrderRow] ?? '';
        const bv = b[sortKey as keyof WorkOrderRow] ?? '';
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av).localeCompare(String(bv), 'pt-BR');
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [orders, statusFilter, typeFilter, search, sortKey, sortDir]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          assetId: Number(createForm.assetId),
          responsibleId: createForm.responsibleId ? Number(createForm.responsibleId) : null,
          dueDate: `${createForm.dueDate}T17:00:00Z`,
        }),
      });
      setCreateOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar OS.');
    }
  }

  async function handleSaveDetail(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    setDetailError('');
    try {
      await apiRequest(`/work-orders/${selectedOrder.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editDetail,
          responsibleId: editDetail.responsibleId ? Number(editDetail.responsibleId) : null,
        }),
      });
      await loadAll();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Erro ao atualizar OS.');
    }
  }

  async function handleToggleChecklist(itemId: number, checked: boolean) {
    if (!selectedOrder) return;
    await apiRequest(`/work-orders/${selectedOrder.id}/checklist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ checked }),
    });
    await loadAll();
  }

  async function handleAddLabor(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder || !laborTechId) return;
    setDetailError('');
    try {
      await apiRequest(`/work-orders/${selectedOrder.id}/labor`, {
        method: 'POST',
        body: JSON.stringify({ technicianId: Number(laborTechId), hours: Number(laborHours) }),
      });
      await loadAll();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Erro ao apontar horas.');
    }
  }

  async function handleIssuePart(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder || !issuePartId) return;
    setDetailError('');
    try {
      await apiRequest(`/work-orders/${selectedOrder.id}/parts`, {
        method: 'POST',
        body: JSON.stringify({
          partId: Number(issuePartId),
          quantity: Number(issueQty),
          movementType: 'saida_os',
        }),
      });
      setIssuePartId('');
      await loadAll();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Erro ao baixar peça.');
    }
  }

  async function handleKanbanDrop(targetStatus: string) {
    if (!draggingId) return;
    const wo = orders.find((o) => o.id === draggingId);
    setDraggingId(null);
    if (!wo || wo.status === targetStatus) return;
    setError('');
    try {
      await apiRequest(`/work-orders/${wo.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: targetStatus }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível mover a OS.');
      openDetail(wo);
      setEditDetail((prev) => ({ ...prev, status: targetStatus }));
      setDetailError(err instanceof Error ? err.message : 'Preencha os campos obrigatórios para concluir.');
    }
  }

  async function handleDelete(id: number) {
    await apiRequest(`/work-orders/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setViewMode('lista')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'lista' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <List className="h-3.5 w-3.5" /> Lista de OS
          </button>
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Columns className="h-3.5 w-3.5" /> Quadro Kanban
          </button>
        </div>

        {permission.create && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> Nova Ordem de Serviço
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <TableToolbar
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Buscar por número OS, TAG, descrição ou técnico..."
      >
        <select
          aria-label="Filtrar por tipo de OS"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
        >
          <option value="">Todos os tipos</option>
          {Object.entries(WO_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Filtrar por status da OS"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
        >
          <option value="">Todos os status</option>
          {Object.entries(WO_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
      </TableToolbar>

      {viewMode === 'kanban' ? (
        <div className="flex snap-x gap-3 overflow-x-auto pb-4">
          {KANBAN_COLUMNS.map((col) => {
            const colOrders = filtered.filter((o) => o.status === col.status);
            return (
              <div
                key={col.status}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleKanbanDrop(col.status)}
                className="w-[min(18rem,85vw)] shrink-0 snap-start rounded-lg border border-slate-200 bg-slate-100/80 p-3 flex flex-col max-h-[70dvh] sm:w-72"
              >
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200">
                  <span className="text-xs font-semibold text-slate-800">{col.label}</span>
                  <span className="font-mono text-xs font-bold text-slate-600">
                    {colOrders.length}
                  </span>
                </div>
                <div className="space-y-2 overflow-y-auto pr-1">
                  {colOrders.map((wo) => {
                    const pri = PRIORITY_LABELS[wo.priority] || PRIORITY_LABELS.media;
                    return (
                      <div
                        key={wo.id}
                        draggable={permission.edit}
                        onDragStart={() => setDraggingId(wo.id)}
                        className="rounded-md border border-slate-200 bg-white p-3 shadow-2xs cursor-grab active:cursor-grabbing hover:border-blue-400"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-blue-700">{wo.code}</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${pri.color}`}>
                            {pri.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-semibold text-slate-900">{wo.assetTag}</p>
                        <p className="mt-1 text-xs text-slate-600 line-clamp-2">{wo.description}</p>
                        <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                          <span className="truncate max-w-[130px]">{wo.responsibleName}</span>
                          <button
                            type="button"
                            onClick={() => openDetail(wo)}
                            className="-mr-2 shrink-0 rounded px-2 py-1 font-semibold text-blue-600 hover:underline"
                          >
                            Executar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <SortableTh label="Número" sortKey="code" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <SortableTh label="Equipamento" sortKey="assetTag" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <th className="px-3 py-2.5 text-xs font-semibold text-slate-600">Tipo / Descrição</th>
                  <SortableTh label="Prioridade" sortKey="priority" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <SortableTh label="Responsável" sortKey="responsibleName" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <SortableTh label="Prazo" sortKey="dueDate" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <SortableTh label="Status" sortKey="status" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} />
                  <SortableTh label="Custo Total" sortKey="totalCost" currentSort={sortKey} currentDir={sortDir} onSort={(k) => { setSortKey(k); setSortDir((d) => d === 'asc' ? 'desc' : 'asc'); }} align="right" />
                  <th className="px-3 py-2.5 text-right text-xs font-semibold text-slate-600">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">Carregando ordens de serviço...</td></tr>
                ) : paged.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-500">Nenhuma OS encontrada.</td></tr>
                ) : (
                  paged.map((wo) => {
                    const st = WO_STATUS_LABELS[wo.status] || WO_STATUS_LABELS.aberta;
                    const pri = PRIORITY_LABELS[wo.priority] || PRIORITY_LABELS.media;
                    return (
                      <tr key={wo.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                          {wo.code}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-mono text-xs font-semibold text-slate-900">{wo.assetTag}</p>
                          <p className="text-xs text-slate-500 truncate max-w-[140px]">{wo.assetName}</p>
                        </td>
                        <td className="px-3 py-2.5 max-w-xs">
                          <p className="text-xs font-semibold text-slate-800">
                            {WO_TYPE_LABELS[wo.orderType] || wo.orderType}
                          </p>
                          <p className="text-xs text-slate-600 truncate">{wo.description}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${pri.color}`}>
                            {pri.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-700 whitespace-nowrap">
                          {wo.responsibleName}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                          {formatDateBR(wo.dueDate)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${st.color}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatCurrencyBRL(wo.totalCost)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openDetail(wo)}
                              aria-label={`Executar e detalhar ${wo.code}`}
                              className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                            >
                              <Wrench className="h-3.5 w-3.5 inline mr-1" /> Detalhes
                            </button>
                            {permission.delete && (
                              <button
                                type="button"
                                onClick={() => handleDelete(wo.id)}
                                aria-label={`Excluir ${wo.code}`}
                                className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            totalPages={Math.max(1, Math.ceil(filtered.length / pageSize))}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Modal Nova OS */}
      <Modal open={createOpen} title="Abrir Nova Ordem de Serviço" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div>
            <label htmlFor="wo-asset" className="block text-xs font-semibold text-slate-700">Equipamento *</label>
            <select
              id="wo-asset"
              required
              value={createForm.assetId}
              onChange={(e) => setCreateForm({ ...createForm, assetId: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Selecione o equipamento...</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="wo-type" className="block text-xs font-semibold text-slate-700">Tipo de OS</label>
              <select
                id="wo-type"
                value={createForm.orderType}
                onChange={(e) => setCreateForm({ ...createForm, orderType: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {Object.entries(WO_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wo-pri" className="block text-xs font-semibold text-slate-700">Prioridade</label>
              <select
                id="wo-pri"
                value={createForm.priority}
                onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="baixa">Baixa</option>
                <option value="media">Média</option>
                <option value="alta">Alta</option>
                <option value="emergencial">Emergencial</option>
              </select>
            </div>
            <div>
              <label htmlFor="wo-resp" className="block text-xs font-semibold text-slate-700">Técnico Responsável</label>
              <select
                id="wo-resp"
                value={createForm.responsibleId}
                onChange={(e) => setCreateForm({ ...createForm, responsibleId: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">A definir</option>
                {technicians.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wo-due" className="block text-xs font-semibold text-slate-700">Prazo</label>
              <input
                id="wo-due"
                type="date"
                value={createForm.dueDate}
                onChange={(e) => setCreateForm({ ...createForm, dueDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="wo-est" className="block text-xs font-semibold text-slate-700">Tempo Estimado (h)</label>
              <input
                id="wo-est"
                type="number"
                step="0.5"
                min="0.5"
                value={createForm.estimatedHours}
                onChange={(e) => setCreateForm({ ...createForm, estimatedHours: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div>
            <label htmlFor="wo-desc" className="block text-xs font-semibold text-slate-700">Descrição do Serviço *</label>
            <textarea
              id="wo-desc"
              required
              rows={3}
              value={createForm.description}
              onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">Criar OS</button>
          </div>
        </form>
      </Modal>

      {/* Modal Execução / Detalhe Completo da OS */}
      <Modal
        open={Boolean(selectedOrder)}
        title={selectedOrder ? `Ordem de Serviço · ${selectedOrder.code} (${selectedOrder.assetTag})` : ''}
        onClose={() => setSelectedId(null)}
        maxWidth="max-w-4xl"
      >
        {selectedOrder && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{selectedOrder.assetName}</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {WO_TYPE_LABELS[selectedOrder.orderType]} · Aberta em {formatDateBR(selectedOrder.openedAt)} · Prazo {formatDateBR(selectedOrder.dueDate)}
                </p>
                <p className="text-sm text-slate-800 mt-2">{selectedOrder.description}</p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 no-print"
              >
                <Printer className="h-3.5 w-3.5" /> Imprimir / Exportar PDF
              </button>
            </div>

            {detailError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {detailError}
              </div>
            )}

            {/* Resumo Automático de Custos */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-[11px] text-slate-500">Horas Estim. / Real.</p>
                <p className="font-mono text-sm font-bold tabular-nums">
                  {selectedOrder.estimatedHours.toFixed(1)}h / {selectedOrder.actualHours.toFixed(1)}h
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Mão de Obra</p>
                <p className="font-mono text-sm font-bold tabular-nums">{formatCurrencyBRL(selectedOrder.laborCost)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Peças Aplicadas</p>
                <p className="font-mono text-sm font-bold tabular-nums">{formatCurrencyBRL(selectedOrder.partsCost)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Terceiros</p>
                <p className="font-mono text-sm font-bold tabular-nums">{formatCurrencyBRL(selectedOrder.thirdPartyCost)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Custo Total OS</p>
                <p className="font-mono text-sm font-bold tabular-nums text-blue-700">{formatCurrencyBRL(selectedOrder.totalCost)}</p>
              </div>
            </div>

            {/* Checklist */}
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 mb-2">
                <CheckSquare className="h-4 w-4 text-blue-600" /> Checklist de Tarefas
              </h4>
              <div className="space-y-1.5">
                {selectedOrder.checklist.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-2.5 rounded border border-slate-200 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      disabled={!permission.edit}
                      checked={item.checked}
                      onChange={(e) => handleToggleChecklist(item.id, e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span className={item.checked ? 'line-through text-slate-400' : 'text-slate-800'}>
                      {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Apontamento de Mão de Obra e Baixa de Peças */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="min-w-0 rounded-lg border border-slate-200 p-4">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 mb-2">
                  <Clock className="h-4 w-4 text-blue-600" /> Apontamento de Mão de Obra
                </h4>
                <ul className="space-y-1 text-xs mb-3">
                  {selectedOrder.laborLogs.length === 0 ? (
                    <li className="text-slate-500">Nenhuma hora apontada ainda.</li>
                  ) : (
                    selectedOrder.laborLogs.map((l) => (
                      <li key={l.id} className="flex justify-between border-b border-slate-100 py-1">
                        <span>{l.technicianName}</span>
                        <span className="font-mono tabular-nums">
                          {l.hours}h · {formatCurrencyBRL(l.calculatedCost)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
                {permission.edit && (
                  <form onSubmit={handleAddLabor} className="flex items-center gap-2">
                    <select
                      aria-label="Técnico do apontamento"
                      value={laborTechId}
                      onChange={(e) => setLaborTechId(e.target.value)}
                      className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      {technicians.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      aria-label="Horas trabalhadas"
                      value={laborHours}
                      onChange={(e) => setLaborHours(e.target.value)}
                      className="w-20 rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums"
                    />
                    <button
                      type="submit"
                      className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Apontar
                    </button>
                  </form>
                )}
              </div>

              <div className="min-w-0 rounded-lg border border-slate-200 p-4">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 mb-2">
                  <Package className="h-4 w-4 text-blue-600" /> Baixa de Peças do Estoque
                </h4>
                <ul className="space-y-1 text-xs mb-3">
                  {selectedOrder.partMoves.length === 0 ? (
                    <li className="text-slate-500">Nenhuma peça baixada nesta OS.</li>
                  ) : (
                    selectedOrder.partMoves.map((m) => (
                      <li key={m.id} className="flex justify-between border-b border-slate-100 py-1">
                        <span className="truncate pr-2">
                          <strong className="font-mono">{m.partCode}</strong> · {m.partDescription}
                        </span>
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          {m.quantity} {m.partUnit} · {formatCurrencyBRL(m.quantity * m.unitCost)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
                {permission.edit && (
                  <form onSubmit={handleIssuePart} className="flex items-center gap-2">
                    <select
                      aria-label="Peça para baixar na OS"
                      value={issuePartId}
                      onChange={(e) => setIssuePartId(e.target.value)}
                      className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      <option value="">Selecionar peça...</option>
                      {parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.description} (Saldo: {p.balance})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      aria-label="Quantidade de peça"
                      value={issueQty}
                      onChange={(e) => setIssueQty(e.target.value)}
                      className="w-16 rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums"
                    />
                    <button
                      type="submit"
                      className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Baixar
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Registro Técnico de Falha e Conclusão */}
            <form onSubmit={handleSaveDetail} className="space-y-3 border-t border-slate-200 pt-4">
              <h4 className="text-sm font-semibold text-slate-900">
                Encerramento Técnico, Falha e Status da OS
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="det-status" className="block text-xs font-semibold text-slate-700">Status</label>
                  <select
                    id="det-status"
                    disabled={!permission.edit}
                    value={editDetail.status}
                    onChange={(e) => setEditDetail({ ...editDetail, status: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    {Object.entries(WO_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="det-tech" className="block text-xs font-semibold text-slate-700">Responsável</label>
                  <select
                    id="det-tech"
                    disabled={!permission.edit}
                    value={editDetail.responsibleId}
                    onChange={(e) => setEditDetail({ ...editDetail, responsibleId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Não atribuído</option>
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="det-down" className="block text-xs font-semibold text-slate-700">
                    Máquina Parada (h) *
                  </label>
                  <input
                    id="det-down"
                    type="number"
                    step="0.5"
                    min="0"
                    disabled={!permission.edit}
                    value={editDetail.downtimeHours}
                    onChange={(e) => setEditDetail({ ...editDetail, downtimeHours: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="det-third" className="block text-xs font-semibold text-slate-700">
                    Custo Terceiros (R$)
                  </label>
                  <input
                    id="det-third"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={!permission.edit}
                    value={editDetail.thirdPartyCost}
                    onChange={(e) => setEditDetail({ ...editDetail, thirdPartyCost: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs tabular-nums"
                  />
                </div>
              </div>

              {learningEnabled && (
                <LearningCausePanel
                  assetId={selectedOrder.assetId}
                  workOrderId={selectedOrder.id}
                  symptom={selectedOrder.symptom}
                  description={selectedOrder.description}
                  onUseSuggestion={(cause, action) =>
                    setEditDetail((prev) => ({
                      ...prev,
                      rootCause: cause,
                      actionTaken: prev.actionTaken || action,
                    }))
                  }
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="det-mode" className="block text-xs font-semibold text-slate-700">
                    Modo de Falha
                  </label>
                  <select
                    id="det-mode"
                    disabled={!permission.edit}
                    value={editDetail.failureMode}
                    onChange={(e) => setEditDetail({ ...editDetail, failureMode: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Selecione...</option>
                    {failureTypes.map((ft) => (
                      <option key={ft.id} value={ft.name}>{ft.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="det-cause" className="block text-xs font-semibold text-slate-700">
                    Causa da Falha (obrigatório para concluir)
                  </label>
                  <input
                    id="det-cause"
                    list="causes-datalist"
                    disabled={!permission.edit}
                    value={editDetail.rootCause}
                    onChange={(e) => setEditDetail({ ...editDetail, rootCause: e.target.value })}
                    placeholder="Selecione ou descreva a causa raiz..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <datalist id="causes-datalist">
                    {failureCauses.map((fc) => (
                      <option key={fc.id} value={fc.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label htmlFor="det-action" className="block text-xs font-semibold text-slate-700">
                  Ação Executada (obrigatório para concluir)
                </label>
                <textarea
                  id="det-action"
                  rows={2}
                  disabled={!permission.edit}
                  value={editDetail.actionTaken}
                  onChange={(e) => setEditDetail({ ...editDetail, actionTaken: e.target.value })}
                  placeholder="Descreva o reparo, ajuste ou substituição realizada..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>

              {selectedOrder.partMoves.length === 0 && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!permission.edit}
                    checked={editDetail.noPartsUsedConfirmed}
                    onChange={(e) => setEditDetail({ ...editDetail, noPartsUsedConfirmed: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Confirmo que esta OS foi executada sem consumo de peças do almoxarifado.
                </label>
              )}

              {permission.edit && (
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="submit"
                    className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Salvar Atualizações da OS
                  </button>
                </div>
              )}
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
