import React, { useEffect, useState } from 'react';
import { ArrowRight, Plus, Star } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal } from '../components/DataTableControls.tsx';
import { formatCurrencyBRL, formatDateBR, type ModulePermission } from '../types.ts';

interface PurchaseRow {
  id: number;
  code: string;
  partId: number;
  partCode: string;
  partDescription: string;
  partUnit: string;
  supplierId: number | null;
  supplierName: string;
  workOrderCode: string | null;
  requesterName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  status: 'solicitacao' | 'cotacao' | 'aprovacao' | 'pedido' | 'recebimento' | 'concluido';
  notes: string;
  createdAt: string;
}

const FLOW_STEPS: Array<{ key: PurchaseRow['status']; label: string; next?: PurchaseRow['status']; nextLabel?: string }> = [
  { key: 'solicitacao', label: 'Solicitação', next: 'cotacao', nextLabel: 'Enviar p/ Cotação' },
  { key: 'cotacao', label: 'Cotação', next: 'aprovacao', nextLabel: 'Submeter Aprovação' },
  { key: 'aprovacao', label: 'Aprovação', next: 'pedido', nextLabel: 'Emitir Pedido' },
  { key: 'pedido', label: 'Pedido Emitido', next: 'recebimento', nextLabel: 'Receber + Estoque' },
  { key: 'recebimento', label: 'Recebido', next: 'concluido', nextLabel: 'Finalizar' },
  { key: 'concluido', label: 'Concluído' },
];

export function PurchasesView({ permission }: { permission: ModulePermission }) {
  const [requests, setRequests] = useState<PurchaseRow[]>([]);
  const [suggestions, setSuggestions] = useState<Array<{
    partId: number;
    partCode: string;
    partDescription: string;
    balance: number;
    minStock: number;
    suggestedQty: number;
    unitCost: number;
  }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{
    id: number;
    name: string;
    cnpj: string;
    contactName: string;
    phone: string;
    email: string;
    avgLeadTimeDays: number;
    rating: number;
  }>>([]);
  const [parts, setParts] = useState<Array<{ id: number; code: string; description: string; unitCost: number }>>([]);
  const [tab, setTab] = useState<'pedidos' | 'fornecedores'>('pedidos');
  const [newOpen, setNewOpen] = useState(false);
  const [supOpen, setSupOpen] = useState(false);
  const [form, setForm] = useState({ partId: '', supplierId: '', quantity: 2, notes: '' });
  const [supForm, setSupForm] = useState({ name: '', cnpj: '', contactName: '', phone: '', email: '', avgLeadTimeDays: 5, rating: 4.5 });
  const [msg, setMsg] = useState('');

  async function loadAll() {
    const res = await apiRequest<{
      purchaseRequests: PurchaseRow[];
      suggestions: typeof suggestions;
      suppliers: typeof suppliers;
      parts: typeof parts;
    }>('/purchases');
    setRequests(res.purchaseRequests);
    setSuggestions(res.suggestions);
    setSuppliers(res.suppliers);
    setParts(res.parts);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleAdvance(pr: PurchaseRow, nextStatus: PurchaseRow['status']) {
    setMsg('');
    await apiRequest(`/purchases/${pr.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: nextStatus,
        supplierId: pr.supplierId || suppliers[0]?.id,
      }),
    });
    if (nextStatus === 'recebimento') {
      setMsg(`Pedido ${pr.code} recebido e ${pr.quantity} ${pr.partUnit} adicionados automaticamente ao estoque!`);
    }
    await loadAll();
  }

  async function handleCreatePurchase(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        partId: Number(form.partId),
        supplierId: form.supplierId ? Number(form.supplierId) : null,
        quantity: Number(form.quantity),
        notes: form.notes,
      }),
    });
    setNewOpen(false);
    await loadAll();
  }

  async function handleCreateSuggestion(s: typeof suggestions[number]) {
    await apiRequest('/purchases', {
      method: 'POST',
      body: JSON.stringify({
        partId: s.partId,
        quantity: s.suggestedQty,
        unitPrice: s.unitCost,
        notes: `Sugestão automática — abaixo do mínimo (${s.balance}/${s.minStock})`,
      }),
    });
    await loadAll();
  }

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
    setSupOpen(false);
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setTab('pedidos')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'pedidos' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Fluxo de Compras ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('fornecedores')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'fornecedores' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Fornecedores ({suppliers.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {permission.create && tab === 'fornecedores' && (
            <button type="button" onClick={() => setSupOpen(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
              <Plus className="h-4 w-4" /> Novo Fornecedor
            </button>
          )}
          {permission.create && tab === 'pedidos' && (
            <button type="button" onClick={() => setNewOpen(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
              <Plus className="h-4 w-4" /> Nova Solicitação de Compra
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</div>
      )}

      {tab === 'fornecedores' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Fornecedor</th>
                <th className="px-3 py-2.5">CNPJ</th>
                <th className="px-3 py-2.5">Contato</th>
                <th className="px-3 py-2.5 text-right">Prazo Médio</th>
                <th className="px-3 py-2.5 text-right">Avaliação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-medium text-slate-900">{s.name}</td>
                  <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{s.cnpj}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">
                    {s.contactName} · {s.phone} · {s.email}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">{s.avgLeadTimeDays} dias</td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums font-semibold text-amber-600">
                    <Star className="h-3.5 w-3.5 inline mr-0.5 fill-amber-400" /> {s.rating.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-5">
          {suggestions.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4">
              <h3 className="text-sm font-semibold text-amber-900 mb-2">
                Sugestões Automáticas por Estoque Mínimo ({suggestions.length} itens)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {suggestions.slice(0, 6).map((s) => (
                  <div key={s.partId} className="flex items-center justify-between rounded border border-amber-200 bg-white px-3 py-2 text-xs">
                    <div className="truncate pr-2">
                      <strong className="font-mono">{s.partCode}</strong> · {s.partDescription}
                      <p className="text-[11px] text-red-600 font-mono">
                        Saldo: {s.balance} / Mín: {s.minStock} · Sugestão: +{s.suggestedQty}
                      </p>
                    </div>
                    {permission.create && (
                      <button
                        type="button"
                        onClick={() => handleCreateSuggestion(s)}
                        className="shrink-0 rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        Solicitar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Pedido</th>
                  <th className="px-3 py-2.5">Peça</th>
                  <th className="px-3 py-2.5">Fornecedor</th>
                  <th className="px-3 py-2.5 text-right">Qtd</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5">Etapa</th>
                  <th className="px-3 py-2.5 text-right">Avançar Fluxo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((pr) => {
                  const step = FLOW_STEPS.find((f) => f.key === pr.status) || FLOW_STEPS[0];
                  return (
                    <tr key={pr.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-xs font-semibold text-blue-700">{pr.code}</span>
                        <p className="font-mono text-[11px] text-slate-500">{formatDateBR(pr.createdAt)}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="text-xs font-medium text-slate-900">
                          <strong className="font-mono">{pr.partCode}</strong> · {pr.partDescription}
                        </p>
                        {pr.workOrderCode && (
                          <p className="text-[11px] text-blue-700 font-mono">Vinculado à {pr.workOrderCode}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-700">{pr.supplierName}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                        {pr.quantity} {pr.partUnit}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatCurrencyBRL(pr.totalPrice)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-block rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {step.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {permission.edit && step.next && (
                          <button
                            type="button"
                            onClick={() => handleAdvance(pr, step.next!)}
                            className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            {step.nextLabel} <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={newOpen} title="Nova Solicitação de Compra" onClose={() => setNewOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div>
            <label htmlFor="pc-part" className="block text-xs font-semibold text-slate-700">Peça *</label>
            <select id="pc-part" required value={form.partId} onChange={(e) => setForm({ ...form, partId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {parts.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.description}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="pc-sup" className="block text-xs font-semibold text-slate-700">Fornecedor Preferencial</label>
            <select id="pc-sup" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Definir na cotação</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="pc-qty" className="block text-xs font-semibold text-slate-700">Quantidade *</label>
            <input id="pc-qty" type="number" min="1" required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm tabular-nums" />
          </div>
          <div>
            <label htmlFor="pc-notes" className="block text-xs font-semibold text-slate-700">Justificativa / Observação</label>
            <input id="pc-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNewOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Gerar Solicitação</button>
          </div>
        </form>
      </Modal>

      <Modal open={supOpen} title="Cadastrar Fornecedor" onClose={() => setSupOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateSupplier} className="space-y-3">
          <div>
            <label htmlFor="sup-name" className="block text-xs font-semibold text-slate-700">Razão Social *</label>
            <input id="sup-name" required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="sup-cnpj" className="block text-xs font-semibold text-slate-700">CNPJ *</label>
            <input id="sup-cnpj" required value={supForm.cnpj} onChange={(e) => setSupForm({ ...supForm, cnpj: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-contact" className="block text-xs font-semibold text-slate-700">Contato</label>
              <input id="sup-contact" value={supForm.contactName} onChange={(e) => setSupForm({ ...supForm, contactName: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="sup-phone" className="block text-xs font-semibold text-slate-700">Telefone</label>
              <input id="sup-phone" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSupOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
