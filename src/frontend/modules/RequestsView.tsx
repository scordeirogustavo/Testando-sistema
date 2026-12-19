import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, SearchCheck, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal, PaginationBar, TableToolbar } from '../components/DataTableControls.tsx';
import { LearningCausePanel } from './LearningView.tsx';
import { formatDateTimeBR, PRIORITY_LABELS, type ModulePermission } from '../types.ts';

interface ServiceRequestRow {
  id: number;
  code: string;
  assetId: number;
  assetTag: string;
  assetName: string;
  requesterName: string;
  description: string;
  photoUrl: string;
  urgency: 'baixa' | 'media' | 'alta' | 'critica';
  productionImpact: string;
  status: 'aberta' | 'em_analise' | 'aprovada' | 'rejeitada';
  rejectionReason: string;
  workOrderCode: string | null;
  createdAt: string;
}

const REQ_STATUS_MAP: Record<string, { label: string; color: string }> = {
  aberta: { label: 'Aberta', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  em_analise: { label: 'Em Análise', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  aprovada: { label: 'Aprovada (OS Gerada)', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejeitada: { label: 'Rejeitada', color: 'bg-red-50 text-red-700 border-red-200' },
};

const IMPACT_LABELS: Record<string, string> = {
  sem_impacto: 'Sem impacto na linha',
  reducao_velocidade: 'Redução de velocidade',
  parada_parcial: 'Parada parcial',
  parada_total: 'Parada total da máquina',
};

export function RequestsView({
  permission,
  learningEnabled = false,
}: {
  permission: ModulePermission;
  learningEnabled?: boolean;
}) {
  const [requests, setRequests] = useState<ServiceRequestRow[]>([]);
  const [assets, setAssets] = useState<Array<{ id: number; tag: string; name: string; hierarchyLevel: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    assetId: '',
    description: '',
    urgency: 'media' as ServiceRequestRow['urgency'],
    productionImpact: 'sem_impacto',
    photoUrl: '',
  });
  const [formError, setFormError] = useState('');

  const [rejectTarget, setRejectTarget] = useState<ServiceRequestRow | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [reqRes, assetRes] = await Promise.all([
        apiRequest<{ requests: ServiceRequestRow[] }>('/requests'),
        apiRequest<{ assets: Array<{ id: number; tag: string; name: string; hierarchyLevel: string }> }>('/assets'),
      ]);
      setRequests(reqRes.requests);
      setAssets(assetRes.assets.filter((a) => a.hierarchyLevel === 'maquina' || a.hierarchyLevel === 'componente'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar solicitações.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return requests.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (q) {
        return (
          r.code.toLowerCase().includes(q) ||
          r.assetTag.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.requesterName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [requests, statusFilter, search]);

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!form.assetId || !form.description.trim()) {
      setFormError('Selecione o equipamento e descreva a ocorrência.');
      return;
    }
    try {
      await apiRequest('/requests', {
        method: 'POST',
        body: JSON.stringify({ ...form, assetId: Number(form.assetId) }),
      });
      setCreateOpen(false);
      setForm({ assetId: '', description: '', urgency: 'media', productionImpact: 'sem_impacto', photoUrl: '' });
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao abrir solicitação.');
    }
  }

  async function updateStatus(id: number, status: 'em_analise' | 'aprovada' | 'rejeitada', reason?: string) {
    setError('');
    try {
      await apiRequest(`/requests/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, rejectionReason: reason }),
      });
      setRejectTarget(null);
      setRejectionReason('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar solicitação.');
    }
  }

  async function handleDelete(id: number) {
    await apiRequest(`/requests/${id}`, { method: 'DELETE' });
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Canal direto de abertura de chamados da produção para análise e conversão em Ordem de Serviço.
        </p>
        {permission.create && (
          <button
            type="button"
            onClick={() => {
              setFormError('');
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> Abrir Solicitação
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
        searchPlaceholder="Buscar solicitação por código, TAG, descrição ou solicitante..."
      >
        <select
          aria-label="Filtrar status da solicitação"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
        >
          <option value="">Todos os status</option>
          <option value="aberta">Aberta</option>
          <option value="em_analise">Em Análise</option>
          <option value="aprovada">Aprovada</option>
          <option value="rejeitada">Rejeitada</option>
        </select>
      </TableToolbar>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Código</th>
                <th className="px-3 py-2.5">Equipamento</th>
                <th className="px-3 py-2.5">Descrição e Impacto</th>
                <th className="px-3 py-2.5">Urgência</th>
                <th className="px-3 py-2.5">Solicitante / Data</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Carregando solicitações...
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Nenhuma solicitação encontrada.
                  </td>
                </tr>
              ) : (
                paged.map((r) => {
                  const st = REQ_STATUS_MAP[r.status] || REQ_STATUS_MAP.aberta;
                  const urg = PRIORITY_LABELS[r.urgency] || PRIORITY_LABELS.media;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                        {r.code}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-xs font-semibold text-slate-900">{r.assetTag}</p>
                        <p className="text-xs text-slate-500 truncate max-w-[160px]">{r.assetName}</p>
                      </td>
                      <td className="px-3 py-2.5 max-w-md">
                        <p className="text-slate-900 text-xs leading-relaxed">{r.description}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Impacto: {IMPACT_LABELS[r.productionImpact] || r.productionImpact}
                        </p>
                        {r.rejectionReason && (
                          <p className="text-[11px] text-red-600 mt-0.5">
                            Justificativa: {r.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium ${urg.color}`}>
                          {urg.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                        <p className="font-medium text-slate-800">{r.requesterName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{formatDateTimeBR(r.createdAt)}</p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${st.color}`}>
                          {st.label}
                        </span>
                        {r.workOrderCode && (
                          <p className="font-mono text-[11px] font-semibold text-blue-700 mt-0.5">
                            Gerou {r.workOrderCode}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {permission.approve && r.status === 'aberta' && (
                            <button
                              type="button"
                              onClick={() => updateStatus(r.id, 'em_analise')}
                              title="Colocar em análise"
                              aria-label={`Analisar ${r.code}`}
                              className="rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <SearchCheck className="h-3.5 w-3.5 inline mr-1" /> Analisar
                            </button>
                          )}
                          {permission.approve && (r.status === 'aberta' || r.status === 'em_analise') && (
                            <>
                              <button
                                type="button"
                                onClick={() => updateStatus(r.id, 'aprovada')}
                                aria-label={`Aprovar ${r.code} e gerar OS`}
                                className="rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3.5 w-3.5 inline mr-0.5" /> Aprovar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectTarget(r);
                                  setRejectionReason('');
                                }}
                                aria-label={`Rejeitar ${r.code}`}
                                className="rounded bg-red-600 px-2 py-1 text-xs font-semibold text-white hover:bg-red-700"
                              >
                                <X className="h-3.5 w-3.5 inline mr-0.5" /> Rejeitar
                              </button>
                            </>
                          )}
                          {permission.delete && (
                            <button
                              type="button"
                              onClick={() => handleDelete(r.id)}
                              aria-label={`Excluir ${r.code}`}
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

      {/* Modal Abrir Solicitação */}
      <Modal open={createOpen} title="Nova Solicitação de Serviço" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="req-asset" className="block text-xs font-semibold text-slate-700">
              Equipamento *
            </label>
            <select
              id="req-asset"
              required
              value={form.assetId}
              onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Selecione a máquina...</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.tag} — {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="req-urg" className="block text-xs font-semibold text-slate-700">
                Urgência
              </label>
              <select
                id="req-urg"
                value={form.urgency}
                onChange={(e) => setForm({ ...form, urgency: e.target.value as ServiceRequestRow['urgency'] })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="baixa">Baixa</option>
                <option value="media">Média</option>
                <option value="alta">Alta</option>
                <option value="critica">Crítica</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-impact" className="block text-xs font-semibold text-slate-700">
                Impacto na Produção
              </label>
              <select
                id="req-impact"
                value={form.productionImpact}
                onChange={(e) => setForm({ ...form, productionImpact: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="sem_impacto">Sem impacto na linha</option>
                <option value="reducao_velocidade">Redução de velocidade</option>
                <option value="parada_parcial">Parada parcial</option>
                <option value="parada_total">Parada total</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="req-desc" className="block text-xs font-semibold text-slate-700">
              Descrição do Problema / Sintoma *
            </label>
            <textarea
              id="req-desc"
              required
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Descreva o ruído, vazamento, falha elétrica ou comportamento observado..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {learningEnabled && form.assetId && form.description.trim().length >= 8 && (
            <LearningCausePanel
              assetId={Number(form.assetId)}
              description={form.description}
            />
          )}
          <div>
            <label htmlFor="req-photo" className="block text-xs font-semibold text-slate-700">
              Referência / URL de Foto (opcional)
            </label>
            <input
              id="req-photo"
              value={form.photoUrl}
              onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
              placeholder="Anexo ou identificação da foto"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Enviar Solicitação
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Rejeitar Solicitação */}
      <Modal
        open={Boolean(rejectTarget)}
        title={rejectTarget ? `Rejeitar Solicitação · ${rejectTarget.code}` : ''}
        onClose={() => setRejectTarget(null)}
        maxWidth="max-w-md"
      >
        {rejectTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Informe a justificativa técnica ou operacional para rejeitar esta solicitação. O
              solicitante receberá uma notificação automática dentro do sistema.
            </p>
            <div>
              <label htmlFor="reject-reason" className="block text-xs font-semibold text-slate-700">
                Justificativa *
              </label>
              <textarea
                id="reject-reason"
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Ex: Ajuste operacional previsto em OPL padrão..."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => updateStatus(rejectTarget.id, 'rejeitada', rejectionReason)}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Confirmar Rejeição
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
