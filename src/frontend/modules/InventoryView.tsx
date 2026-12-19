import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal, PaginationBar, TableToolbar } from '../components/DataTableControls.tsx';
import { formatCurrencyBRL, formatDateTimeBR, type ModuleKey, type ModulePermission } from '../types.ts';

interface PartRow {
  id: number;
  code: string;
  description: string;
  unit: string;
  manufacturer: string;
  unitCost: number;
  physicalLocation: string;
  balance: number;
  minStock: number;
  maxStock: number;
  reorderPoint: number;
  abcClass: 'A' | 'B' | 'C';
  reservedQty: number;
  availableBalance: number;
  totalStockValue: number;
  isBelowMin: boolean;
  daysWithoutMove: number;
  sharePercent: number;
}

export function InventoryView({
  permission,
  onNavigate,
}: {
  permission: ModulePermission;
  onNavigate: (mod: ModuleKey) => void;
}) {
  const [parts, setParts] = useState<PartRow[]>([]);
  const [movements, setMovements] = useState<Array<{
    id: number;
    partCode: string;
    partDescription: string;
    partUnit: string;
    movementType: string;
    quantity: number;
    unitCost: number;
    workOrderCode: string | null;
    userName: string;
    notes: string;
    createdAt: string;
  }>>([]);
  const [reservations, setReservations] = useState<Array<{
    id: number;
    partCode: string;
    partDescription: string;
    workOrderCode: string;
    quantity: number;
    status: string;
  }>>([]);
  const [openOrders, setOpenOrders] = useState<Array<{ id: number; code: string; assetTag: string }>>([]);
  const [tab, setTab] = useState<'catalogo' | 'movimentacoes' | 'abc' | 'paradas' | 'reservas'>('catalogo');
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 12;
  const [error, setError] = useState('');

  const [partModal, setPartModal] = useState(false);
  const [newPart, setNewPart] = useState({
    code: '',
    description: '',
    unit: 'UN',
    manufacturer: '',
    unitCost: 0,
    physicalLocation: '',
    balance: 0,
    minStock: 2,
    maxStock: 10,
    reorderPoint: 4,
  });

  const [moveModal, setMoveModal] = useState<PartRow | null>(null);
  const [moveForm, setMoveForm] = useState({
    movementType: 'entrada' as 'entrada' | 'saida_os' | 'devolucao' | 'ajuste',
    quantity: 1,
    notes: '',
  });

  const [resModal, setResModal] = useState(false);
  const [resForm, setResForm] = useState({ partId: '', workOrderId: '', quantity: 1 });

  async function loadAll() {
    try {
      const [pRes, woRes] = await Promise.all([
        apiRequest<{ parts: PartRow[]; movements: typeof movements; reservations: typeof reservations }>('/parts'),
        apiRequest<{ workOrders: Array<{ id: number; code: string; assetTag: string; status: string }> }>('/work-orders').catch(() => ({ workOrders: [] })),
      ]);
      setParts(pRes.parts);
      setMovements(pRes.movements);
      setReservations(pRes.reservations);
      setOpenOrders(
        woRes.workOrders.filter((w) => w.status !== 'concluida' && w.status !== 'cancelada'),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar estoque.');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return parts.filter((p) => {
      if (onlyLow && !p.isBelowMin) return false;
      if (q) {
        return (
          p.code.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.physicalLocation.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [parts, onlyLow, search]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function handleCreatePart(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/parts', { method: 'POST', body: JSON.stringify(newPart) });
      setPartModal(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar peça.');
    }
  }

  async function handleMoveStock(e: React.FormEvent) {
    e.preventDefault();
    if (!moveModal) return;
    setError('');
    try {
      await apiRequest(`/parts/${moveModal.id}/movements`, {
        method: 'POST',
        body: JSON.stringify(moveForm),
      });
      setMoveModal(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar movimentação.');
    }
  }

  async function handleQuickPurchase(part: PartRow) {
    const qty = Math.max(1, part.maxStock - part.balance);
    await apiRequest('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        partId: part.id,
        quantity: qty,
        notes: `Reposição automática estoque mínimo (${part.code})`,
      }),
    });
    onNavigate('compras');
  }

  async function handleCreateReservation(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/parts/reservations', {
      method: 'POST',
      body: JSON.stringify({
        partId: Number(resForm.partId),
        workOrderId: Number(resForm.workOrderId),
        quantity: Number(resForm.quantity),
      }),
    });
    setResModal(false);
    await loadAll();
  }

  async function handleDelete(id: number) {
    await apiRequest(`/parts/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  const belowMinCount = parts.filter((p) => p.isBelowMin).length;
  const totalValue = parts.reduce((s, p) => s + p.totalStockValue, 0);
  const stagnantParts = parts.filter((p) => p.daysWithoutMove >= 30);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Itens Ativos no Almoxarifado</p>
          <p className="mt-1 font-mono text-lg sm:text-2xl font-bold tabular-nums">{parts.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Valor Total em Estoque</p>
          <p className="mt-1 font-mono text-lg sm:text-2xl font-bold tabular-nums text-blue-700">
            {formatCurrencyBRL(totalValue)}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Abaixo do Estoque Mínimo</p>
          <p className={`mt-1 font-mono text-lg sm:text-2xl font-bold tabular-nums ${belowMinCount > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            {belowMinCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Peças Sem Movimento (+30d)</p>
          <p className="mt-1 font-mono text-lg sm:text-2xl font-bold tabular-nums text-amber-700">
            {stagnantParts.length}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {[
            ['catalogo', 'Catálogo de Peças'],
            ['movimentacoes', 'Movimentações'],
            ['abc', 'Curva ABC'],
            ['paradas', 'Sem Movimentação'],
            ['reservas', `Reservas (${reservations.length})`],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {permission.edit && (
            <button
              type="button"
              onClick={() => setResModal(true)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reservar para OS
            </button>
          )}
          {permission.create && (
            <button
              type="button"
              onClick={() => setPartModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> Nova Peça
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      )}

      {tab === 'movimentacoes' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Data</th>
                <th className="px-3 py-2.5">Peça</th>
                <th className="px-3 py-2.5">Tipo</th>
                <th className="px-3 py-2.5 text-right">Qtd</th>
                <th className="px-3 py-2.5">OS / Observação</th>
                <th className="px-3 py-2.5">Responsável</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-mono">{formatDateTimeBR(m.createdAt)}</td>
                  <td className="px-3 py-2">
                    <strong className="font-mono">{m.partCode}</strong> · {m.partDescription}
                  </td>
                  <td className="px-3 py-2 uppercase font-semibold">{m.movementType.replace('_', ' ')}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {m.quantity} {m.partUnit}
                  </td>
                  <td className="px-3 py-2 text-slate-600">
                    {m.workOrderCode ? `${m.workOrderCode} · ` : ''}{m.notes}
                  </td>
                  <td className="px-3 py-2">{m.userName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'reservas' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">OS</th>
                <th className="px-3 py-2.5">Peça</th>
                <th className="px-3 py-2.5 text-right">Qtd Reservada</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reservations.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-mono font-semibold text-blue-700">{r.workOrderCode}</td>
                  <td className="px-3 py-2"><strong className="font-mono">{r.partCode}</strong> · {r.partDescription}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{r.quantity}</td>
                  <td className="px-3 py-2 capitalize">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <TableToolbar search={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} searchPlaceholder="Buscar peça por código, descrição ou endereço...">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 px-2">
              <input
                type="checkbox"
                checked={onlyLow}
                onChange={(e) => { setOnlyLow(e.target.checked); setPage(1); }}
                className="rounded border-slate-300 text-blue-600"
              />
              Somente abaixo do mínimo
            </label>
          </TableToolbar>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Código</th>
                    <th className="px-3 py-2.5">Descrição</th>
                    <th className="px-3 py-2.5">Endereço</th>
                    <th className="px-3 py-2.5">ABC</th>
                    <th className="px-3 py-2.5 text-right">Saldo / Mín / Máx</th>
                    <th className="px-3 py-2.5 text-right">Custo Unit.</th>
                    {tab === 'paradas' && <th className="px-3 py-2.5 text-right">Dias Parada</th>}
                    <th className="px-3 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(tab === 'paradas' ? stagnantParts : tab === 'abc' ? [...filtered].sort((a, b) => a.abcClass.localeCompare(b.abcClass)) : paged).map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">{p.code}</td>
                      <td className="px-3 py-2.5">
                        <p className="text-xs font-medium text-slate-900">{p.description}</p>
                        <p className="text-[11px] text-slate-500">{p.manufacturer || '—'} · {p.unit}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{p.physicalLocation}</td>
                      <td className="px-3 py-2.5 font-mono text-xs font-bold">
                        <span className={`inline-block rounded border px-1.5 py-0.5 ${p.abcClass === 'A' ? 'bg-red-50 border-red-200 text-red-700' : p.abcClass === 'B' ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-100 border-slate-200 text-slate-600'}`}>
                          {p.abcClass}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                        <span className={p.isBelowMin ? 'font-bold text-red-600' : 'font-semibold text-slate-900'}>
                          {p.balance}
                        </span>{' '}
                        <span className="text-slate-400">/ {p.minStock} / {p.maxStock}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                        {formatCurrencyBRL(p.unitCost)}
                      </td>
                      {tab === 'paradas' && (
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-amber-700">
                          {p.daysWithoutMove} dias
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {permission.edit && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoveModal(p);
                                setMoveForm({ movementType: 'entrada', quantity: 1, notes: '' });
                              }}
                              className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5 inline mr-1" /> Movimentar
                            </button>
                          )}
                          {p.isBelowMin && (
                            <button
                              type="button"
                              onClick={() => handleQuickPurchase(p)}
                              title="Gerar solicitação de compra"
                              className="rounded bg-amber-600 px-2 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                            >
                              <ShoppingCart className="h-3.5 w-3.5 inline" />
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
                  ))}
                </tbody>
              </table>
            </div>
            {tab === 'catalogo' && (
              <PaginationBar
                page={page}
                totalPages={Math.max(1, Math.ceil(filtered.length / pageSize))}
                totalItems={filtered.length}
                onPageChange={setPage}
              />
            )}
          </div>
        </>
      )}

      {/* Modal Nova Peça */}
      <Modal open={partModal} title="Cadastrar Nova Peça no Estoque" onClose={() => setPartModal(false)}>
        <form onSubmit={handleCreatePart} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="part-code" className="block text-xs font-semibold text-slate-700">Código *</label>
              <input id="part-code" required value={newPart.code} onChange={(e) => setNewPart({ ...newPart, code: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="part-desc" className="block text-xs font-semibold text-slate-700">Descrição *</label>
              <input id="part-desc" required value={newPart.description} onChange={(e) => setNewPart({ ...newPart, description: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="part-unit" className="block text-xs font-semibold text-slate-700">Unidade</label>
              <input id="part-unit" value={newPart.unit} onChange={(e) => setNewPart({ ...newPart, unit: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
            <div>
              <label htmlFor="part-cost" className="block text-xs font-semibold text-slate-700">Custo (R$)</label>
              <input id="part-cost" type="number" step="0.01" value={newPart.unitCost} onChange={(e) => setNewPart({ ...newPart, unitCost: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
            </div>
            <div>
              <label htmlFor="part-loc" className="block text-xs font-semibold text-slate-700">Localização</label>
              <input id="part-loc" value={newPart.physicalLocation} onChange={(e) => setNewPart({ ...newPart, physicalLocation: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
            <div>
              <label htmlFor="part-bal" className="block text-xs font-semibold text-slate-700">Saldo Inicial</label>
              <input id="part-bal" type="number" value={newPart.balance} onChange={(e) => setNewPart({ ...newPart, balance: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="part-min" className="block text-xs font-semibold text-slate-700">Mínimo</label>
              <input id="part-min" type="number" value={newPart.minStock} onChange={(e) => setNewPart({ ...newPart, minStock: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
            </div>
            <div>
              <label htmlFor="part-rop" className="block text-xs font-semibold text-slate-700">Ponto Reposição</label>
              <input id="part-rop" type="number" value={newPart.reorderPoint} onChange={(e) => setNewPart({ ...newPart, reorderPoint: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
            </div>
            <div>
              <label htmlFor="part-max" className="block text-xs font-semibold text-slate-700">Máximo</label>
              <input id="part-max" type="number" value={newPart.maxStock} onChange={(e) => setNewPart({ ...newPart, maxStock: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs tabular-nums" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setPartModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar Peça</button>
          </div>
        </form>
      </Modal>

      {/* Modal Movimentação */}
      <Modal open={Boolean(moveModal)} title={moveModal ? `Movimentar Estoque · ${moveModal.code}` : ''} onClose={() => setMoveModal(null)} maxWidth="max-w-md">
        {moveModal && (
          <form onSubmit={handleMoveStock} className="space-y-4">
            <p className="text-xs text-slate-600">
              {moveModal.description} · Saldo atual: <strong className="font-mono">{moveModal.balance} {moveModal.unit}</strong>
            </p>
            <div>
              <label htmlFor="mov-type" className="block text-xs font-semibold text-slate-700">Tipo de Movimentação</label>
              <select
                id="mov-type"
                value={moveForm.movementType}
                onChange={(e) => setMoveForm({ ...moveForm, movementType: e.target.value as typeof moveForm.movementType })}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="entrada">Entrada (Compra / Reposição)</option>
                <option value="devolucao">Devolução de OS</option>
                <option value="saida_os">Saída Avulsa</option>
                <option value="ajuste">Ajuste de Inventário (Novo Saldo)</option>
              </select>
            </div>
            <div>
              <label htmlFor="mov-qty" className="block text-xs font-semibold text-slate-700">Quantidade</label>
              <input
                id="mov-qty"
                type="number"
                min="0"
                step="0.5"
                value={moveForm.quantity}
                onChange={(e) => setMoveForm({ ...moveForm, quantity: Number(e.target.value) })}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="mov-notes" className="block text-xs font-semibold text-slate-700">Observação / NF</label>
              <input
                id="mov-notes"
                value={moveForm.notes}
                onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveModal(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
              <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Confirmar</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Reserva */}
      <Modal open={resModal} title="Reservar Peça para OS Planejada" onClose={() => setResModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateReservation} className="space-y-4">
          <div>
            <label htmlFor="res-wo" className="block text-xs font-semibold text-slate-700">Ordem de Serviço</label>
            <select id="res-wo" required value={resForm.workOrderId} onChange={(e) => setResForm({ ...resForm, workOrderId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {openOrders.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.assetTag}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="res-part" className="block text-xs font-semibold text-slate-700">Peça</label>
            <select id="res-part" required value={resForm.partId} onChange={(e) => setResForm({ ...resForm, partId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {parts.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.description} (Disp: {p.availableBalance})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="res-qty" className="block text-xs font-semibold text-slate-700">Quantidade</label>
            <input id="res-qty" type="number" min="1" value={resForm.quantity} onChange={(e) => setResForm({ ...resForm, quantity: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm tabular-nums" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Reservar</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
