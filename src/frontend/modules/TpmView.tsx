import React, { useEffect, useState } from 'react';
import { BookOpen, CheckSquare, Plus, Tag } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal } from '../components/DataTableControls.tsx';
import { formatDateBR, type ModulePermission } from '../types.ts';

interface TpmData {
  tags: Array<{
    id: number;
    code: string;
    assetTag: string;
    assetName: string;
    reporterName: string;
    tagColor: 'vermelha' | 'azul' | 'amarela';
    category: string;
    description: string;
    status: 'aberta' | 'em_tratamento' | 'resolvida';
    correctiveAction: string;
    createdAt: string;
  }>;
  routines: Array<{
    id: number;
    assetTag: string;
    assetName: string;
    title: string;
    frequency: string;
    lilaSteps: Array<{ step: string; category: string; ok: boolean }>;
    lastExecutedAt: string | null;
  }>;
  opls: Array<{
    id: number;
    code: string;
    assetTag: string;
    authorName: string;
    title: string;
    category: string;
    keyPoint: string;
    description: string;
    safetyAlert: string;
  }>;
}

export function TpmView({ permission }: { permission: ModulePermission }) {
  const [data, setData] = useState<TpmData | null>(null);
  const [assets, setAssets] = useState<Array<{ id: number; tag: string; name: string; hierarchyLevel: string }>>([]);
  const [tab, setTab] = useState<'etiquetas' | 'autonoma' | 'opl'>('etiquetas');
  const [tagModal, setTagModal] = useState(false);
  const [oplModal, setOplModal] = useState(false);

  const [tagForm, setTagForm] = useState({ assetId: '', tagColor: 'azul' as 'vermelha' | 'azul' | 'amarela', category: 'Limpeza / Contaminação', description: '' });
  const [oplForm, setOplForm] = useState({ assetId: '', title: '', category: 'conhecimento_basico', keyPoint: '', description: '', safetyAlert: '' });

  async function loadAll() {
    const [tpmRes, assetRes] = await Promise.all([
      apiRequest<TpmData>('/tpm'),
      apiRequest<{ assets: Array<{ id: number; tag: string; name: string; hierarchyLevel: string }> }>('/assets'),
    ]);
    setData(tpmRes);
    setAssets(assetRes.assets.filter((a) => a.hierarchyLevel === 'maquina'));
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateTag(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/tpm/tags', {
      method: 'POST',
      body: JSON.stringify({ ...tagForm, assetId: Number(tagForm.assetId) }),
    });
    setTagModal(false);
    await loadAll();
  }

  async function handleResolveTag(id: number, status: 'em_tratamento' | 'resolvida') {
    await apiRequest(`/tpm/tags/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, correctiveAction: status === 'resolvida' ? 'Anomalia tratada e verificada em linha.' : 'Em programação.' }),
    });
    await loadAll();
  }

  async function handleToggleLila(routine: TpmData['routines'][number], idx: number) {
    const nextSteps = routine.lilaSteps.map((s, i) => (i === idx ? { ...s, ok: !s.ok } : s));
    await apiRequest(`/tpm/routines/${routine.id}/execute`, {
      method: 'POST',
      body: JSON.stringify({ lilaSteps: nextSteps }),
    });
    await loadAll();
  }

  async function handleCreateOpl(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/tpm/opls', {
      method: 'POST',
      body: JSON.stringify({ ...oplForm, assetId: oplForm.assetId ? Number(oplForm.assetId) : null }),
    });
    setOplModal(false);
    await loadAll();
  }

  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Carregando TPM...</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button type="button" onClick={() => setTab('etiquetas')} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'etiquetas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            <Tag className="h-3.5 w-3.5" /> Etiquetas de Anomalia ({data.tags.length})
          </button>
          <button type="button" onClick={() => setTab('autonoma')} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'autonoma' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            <CheckSquare className="h-3.5 w-3.5" /> Manutenção Autônoma LILA
          </button>
          <button type="button" onClick={() => setTab('opl')} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'opl' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            <BookOpen className="h-3.5 w-3.5" /> Lições de Um Ponto (OPL)
          </button>
        </div>

        <div className="flex items-center gap-2">
          {permission.create && tab === 'etiquetas' && (
            <button type="button" onClick={() => setTagModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Registrar Etiqueta TPM
            </button>
          )}
          {permission.create && tab === 'opl' && (
            <button type="button" onClick={() => setOplModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Nova OPL
            </button>
          )}
        </div>
      </div>

      {tab === 'etiquetas' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.tags.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-900">{t.code} · {t.assetTag}</span>
                <span
                  className={`rounded border px-2 py-0.5 text-xs font-semibold capitalize ${
                    t.tagColor === 'vermelha'
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : t.tagColor === 'azul'
                        ? 'border-blue-200 bg-blue-50 text-blue-700'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  Etiqueta {t.tagColor}
                </span>
              </div>
              <p className="text-xs font-semibold text-slate-700">{t.category}</p>
              <p className="text-sm text-slate-800">{t.description}</p>
              {t.correctiveAction && (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded p-2">
                  Tratativa: {t.correctiveAction}
                </p>
              )}
              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                <span className="text-slate-500">Por {t.reporterName} · {formatDateBR(t.createdAt)}</span>
                {permission.edit && t.status !== 'resolvida' && (
                  <button
                    type="button"
                    onClick={() => handleResolveTag(t.id, 'resolvida')}
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    Marcar Resolvida
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'autonoma' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.routines.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono text-xs font-semibold text-blue-700">{r.assetTag}</span>
                  <h3 className="text-base font-semibold text-slate-900">{r.title}</h3>
                </div>
                <span className="text-xs capitalize text-slate-500">Frequência: {r.frequency}</span>
              </div>
              <div className="space-y-2">
                {r.lilaSteps.map((step, idx) => (
                  <label key={idx} className="flex items-center justify-between gap-3 rounded border border-slate-200 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={step.ok}
                        onChange={() => handleToggleLila(r, idx)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span className={step.ok ? 'text-slate-900' : 'text-slate-700'}>{step.step}</span>
                    </span>
                    <span className="font-semibold text-slate-500 shrink-0">{step.category}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">
                Última execução: {r.lastExecutedAt ? formatDateBR(r.lastExecutedAt) : 'Pendente'}
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === 'opl' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data.opls.map((o) => (
            <div key={o.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-blue-700">{o.code} · {o.assetTag}</span>
                <span className="text-slate-500 capitalize">{o.category.replace('_', ' ')}</span>
              </div>
              <h3 className="text-sm font-semibold text-slate-900">{o.title}</h3>
              <div className="rounded border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-900">
                <strong>Ponto-Chave:</strong> {o.keyPoint}
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">{o.description}</p>
              {o.safetyAlert && (
                <p className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                  <strong>Alerta de Segurança:</strong> {o.safetyAlert}
                </p>
              )}
              <p className="text-[11px] text-slate-400 pt-1">Autor: {o.authorName}</p>
            </div>
          ))}
        </div>
      )}

      <Modal open={tagModal} title="Registrar Etiqueta de Anomalia TPM" onClose={() => setTagModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateTag} className="space-y-3">
          <div>
            <label htmlFor="tpm-asset" className="block text-xs font-semibold text-slate-700">Equipamento *</label>
            <select id="tpm-asset" required value={tagForm.assetId} onChange={(e) => setTagForm({ ...tagForm, assetId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tpm-color" className="block text-xs font-semibold text-slate-700">Tipo de Etiqueta</label>
              <select id="tpm-color" value={tagForm.tagColor} onChange={(e) => setTagForm({ ...tagForm, tagColor: e.target.value as typeof tagForm.tagColor })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs">
                <option value="azul">Azul (Autônoma / Operação)</option>
                <option value="vermelha">Vermelha (Manutenção Especializada)</option>
                <option value="amarela">Amarela (Segurança / Ergonomia)</option>
              </select>
            </div>
            <div>
              <label htmlFor="tpm-cat" className="block text-xs font-semibold text-slate-700">Categoria</label>
              <input id="tpm-cat" value={tagForm.category} onChange={(e) => setTagForm({ ...tagForm, category: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label htmlFor="tpm-desc" className="block text-xs font-semibold text-slate-700">Descrição da Anomalia *</label>
            <textarea id="tpm-desc" required rows={3} value={tagForm.description} onChange={(e) => setTagForm({ ...tagForm, description: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTagModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Registrar</button>
          </div>
        </form>
      </Modal>

      <Modal open={oplModal} title="Nova Lição de Um Ponto (OPL)" onClose={() => setOplModal(false)}>
        <form onSubmit={handleCreateOpl} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="opl-asset" className="block text-xs font-semibold text-slate-700">Equipamento</label>
              <select id="opl-asset" value={oplForm.assetId} onChange={(e) => setOplForm({ ...oplForm, assetId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
                <option value="">Geral da Fábrica</option>
                {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="opl-cat" className="block text-xs font-semibold text-slate-700">Categoria</label>
              <select id="opl-cat" value={oplForm.category} onChange={(e) => setOplForm({ ...oplForm, category: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
                <option value="conhecimento_basico">Conhecimento Básico</option>
                <option value="caso_melhoria">Caso de Melhoria</option>
                <option value="caso_problema">Caso de Problema</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="opl-title" className="block text-xs font-semibold text-slate-700">Título da OPL *</label>
            <input id="opl-title" required value={oplForm.title} onChange={(e) => setOplForm({ ...oplForm, title: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="opl-kp" className="block text-xs font-semibold text-slate-700">Ponto-Chave *</label>
            <input id="opl-kp" required value={oplForm.keyPoint} onChange={(e) => setOplForm({ ...oplForm, keyPoint: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="opl-desc" className="block text-xs font-semibold text-slate-700">Explicação Prática</label>
            <textarea id="opl-desc" rows={2} value={oplForm.description} onChange={(e) => setOplForm({ ...oplForm, description: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="opl-saf" className="block text-xs font-semibold text-slate-700">Alerta de Segurança</label>
            <input id="opl-saf" value={oplForm.safetyAlert} onChange={(e) => setOplForm({ ...oplForm, safetyAlert: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOplModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Publicar OPL</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
