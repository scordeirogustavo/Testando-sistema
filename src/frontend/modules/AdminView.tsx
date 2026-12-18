import React, { useEffect, useState } from 'react';
import { Building2, History, Plus, Shield, Trash2, Upload } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal } from '../components/DataTableControls.tsx';
import { formatDateBR, formatDateTimeBR, MODULE_META, type CompanySettings, type ModuleKey, type ModulePermission, type Profile } from '../types.ts';

interface AdminData {
  users: Array<{
    id: number;
    profileId: number;
    profileName: string;
    name: string;
    email: string;
    department: string;
    active: boolean;
  }>;
  profiles: Profile[];
  areas: Array<{ id: number; code: string; name: string; description: string }>;
  costCenters: Array<{ id: number; code: string; name: string; monthlyBudget: number }>;
  specialties: Array<{ id: number; code: string; name: string }>;
  failureTypes: Array<{ id: number; code: string; name: string; category: string }>;
  failureCauses: Array<{ id: number; code: string; name: string }>;
  auditLogs: Array<{
    id: number;
    userName: string;
    entity: string;
    recordId: number;
    action: string;
    summary: string;
    createdAt: string;
  }>;
}

export function AdminView({ permission }: { permission: ModulePermission }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [leadDaysInput, setLeadDaysInput] = useState('7, 1, 0');
  const [mergeWindowInput, setMergeWindowInput] = useState(5);
  const [tab, setTab] = useState<'usuarios' | 'permissoes' | 'cadastros' | 'auditoria' | 'importacao' | 'empresa'>('usuarios');
  const [userModal, setUserModal] = useState(false);
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', profileId: 5, department: 'Manutenção' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [selectedProfileId, setSelectedProfileId] = useState<number>(5);
  const [catType, setCatType] = useState<'areas' | 'costCenters' | 'specialties' | 'failureTypes' | 'failureCauses'>('areas');
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');

  const [importEntity, setImportEntity] = useState<'assets' | 'parts'>('assets');
  const [csvText, setCsvText] = useState(
    'TAG;Nome;Fabricante;Modelo;Localizacao;Criticidade\nCOR-PRN-09;Prensa Auxiliar 15T;Atom;S-15;Galpao A;B',
  );

  async function loadAll() {
    const [res, compRes] = await Promise.all([
      apiRequest<AdminData>('/admin/overview'),
      apiRequest<{ company: CompanySettings }>('/company/settings'),
    ]);
    setData(res);
    setCompany(compRes.company);
    setLeadDaysInput(compRes.company.plannedAlertDays.join(', '));
    setMergeWindowInput(compRes.company.preventiveMergeWindowDays);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(userForm) });
      setUserModal(false);
      setUserForm({ name: '', email: '', password: '', profileId: 5, department: 'Manutenção' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar usuário.');
    }
  }

  async function handleDeleteUser(id: number) {
    setError('');
    try {
      await apiRequest(`/admin/users/${id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir usuário.');
    }
  }

  async function handleTogglePermission(profile: Profile, modKey: ModuleKey, permField: keyof ModulePermission) {
    const updatedPerms = {
      ...profile.permissions,
      [modKey]: {
        ...profile.permissions[modKey],
        [permField]: !profile.permissions[modKey]?.[permField],
      },
    };
    await apiRequest(`/admin/profiles/${profile.id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ permissions: updatedPerms }),
    });
    await loadAll();
  }

  async function handleCreateCatalog(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/admin/catalogs/${catType}`, {
        method: 'POST',
        body: JSON.stringify({ code: catCode, name: catName }),
      });
      setCatCode('');
      setCatName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar cadastro auxiliar.');
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const res = await apiRequest<{ imported: number; errors: string[] }>('/admin/import', {
        method: 'POST',
        body: JSON.stringify({ entity: importEntity, csvContent: csvText }),
      });
      setMsg(
        `Importação concluída: ${res.imported} registro(s) importado(s).` +
          (res.errors.length > 0 ? ` Avisos: ${res.errors.join(' | ')}` : ''),
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro na importação CSV.');
    }
  }

  if (!data) return <div className="p-8 text-center text-sm text-slate-500">Carregando administração...</div>;

  const selectedProfile = data.profiles.find((p) => p.id === selectedProfileId) || data.profiles[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {[
            ['usuarios', 'Usuários'],
            ['permissoes', 'Perfis & Permissões'],
            ['cadastros', 'Cadastros Auxiliares'],
            ['auditoria', 'Log de Auditoria'],
            ['importacao', 'Importação CSV/Excel'],
            ['empresa', 'Configurações da Empresa'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {permission.create && tab === 'usuarios' && (
          <button type="button" onClick={() => setUserModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-4 w-4" /> Novo Usuário
          </button>
        )}
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {msg && <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</div>}

      {tab === 'usuarios' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Nome</th>
                <th className="px-3 py-2.5">E-mail</th>
                <th className="px-3 py-2.5">Perfil de Acesso</th>
                <th className="px-3 py-2.5">Departamento</th>
                <th className="px-3 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-medium text-slate-900">{u.name}</td>
                  <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{u.email}</td>
                  <td className="px-3 py-2.5 text-xs font-semibold text-blue-700">{u.profileName}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">{u.department}</td>
                  <td className="px-3 py-2.5 text-right">
                    {permission.delete && (
                      <button type="button" onClick={() => handleDeleteUser(u.id)} aria-label={`Excluir usuário ${u.email}`} className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'permissoes' && selectedProfile && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-600" />
              <label htmlFor="prof-select" className="text-sm font-semibold text-slate-900">Perfil Selecionado:</label>
              <select
                id="prof-select"
                value={selectedProfile.id}
                onChange={(e) => setSelectedProfileId(Number(e.target.value))}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium"
              >
                {data.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <p className="text-xs text-slate-500">{selectedProfile.description}</p>
          </div>
          <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2">Módulo</th>
                <th className="px-3 py-2 text-center">Visualizar</th>
                <th className="px-3 py-2 text-center">Criar</th>
                <th className="px-3 py-2 text-center">Editar</th>
                <th className="px-3 py-2 text-center">Excluir</th>
                <th className="px-3 py-2 text-center">Aprovar / Gerar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MODULE_META.map((m) => {
                const p = selectedProfile.permissions[m.key];
                return (
                  <tr key={m.key}>
                    <td className="px-3 py-2 font-medium text-slate-900">{m.label}</td>
                    {(['view', 'create', 'edit', 'delete', 'approve'] as Array<keyof ModulePermission>).map((field) => (
                      <td key={field} className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          disabled={!permission.edit}
                          checked={Boolean(p?.[field])}
                          onChange={() => handleTogglePermission(selectedProfile, m.key, field)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {tab === 'cadastros' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Novo Registro Auxiliar</h3>
            <form onSubmit={handleCreateCatalog} className="space-y-3">
              <div>
                <label htmlFor="cat-type" className="block text-xs font-semibold text-slate-700">Tabela Auxiliar</label>
                <select id="cat-type" value={catType} onChange={(e) => setCatType(e.target.value as typeof catType)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
                  <option value="areas">Áreas da Fábrica</option>
                  <option value="costCenters">Centros de Custo</option>
                  <option value="specialties">Especialidades Técnicas</option>
                  <option value="failureTypes">Tipos / Modos de Falha</option>
                  <option value="failureCauses">Causas Raiz Padrão</option>
                </select>
              </div>
              <div>
                <label htmlFor="cat-code" className="block text-xs font-semibold text-slate-700">Código *</label>
                <input id="cat-code" required value={catCode} onChange={(e) => setCatCode(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
              </div>
              <div>
                <label htmlFor="cat-name" className="block text-xs font-semibold text-slate-700">Nome / Descrição *</label>
                <input id="cat-name" required value={catName} onChange={(e) => setCatName(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
              </div>
              {permission.create && (
                <button type="submit" className="w-full rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white">
                  Adicionar Cadastro
                </button>
              )}
            </form>
          </div>
          <div className="lg:col-span-8 rounded-lg border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Itens Cadastrados</h3>
            <ul className="divide-y divide-slate-100 text-xs">
              {(catType === 'areas'
                ? data.areas
                : catType === 'costCenters'
                  ? data.costCenters
                  : catType === 'specialties'
                    ? data.specialties
                    : catType === 'failureTypes'
                      ? data.failureTypes
                      : data.failureCauses
              ).map((item) => (
                <li key={item.id} className="py-2 flex justify-between">
                  <span className="font-mono font-semibold text-blue-700">{item.code}</span>
                  <span className="text-slate-800">{item.name}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === 'auditoria' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center gap-2">
            <History className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Trilha de Auditoria e Exclusões Lógicas</h3>
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full min-w-[36rem] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2">Data / Hora</th>
                  <th className="px-3 py-2">Usuário</th>
                  <th className="px-3 py-2">Entidade</th>
                  <th className="px-3 py-2">Ação</th>
                  <th className="px-3 py-2">Resumo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDateTimeBR(log.createdAt)}</td>
                    <td className="px-3 py-2 font-medium">{log.userName}</td>
                    <td className="px-3 py-2 font-mono">{log.entity}</td>
                    <td className="px-3 py-2 uppercase font-semibold">{log.action}</td>
                    <td className="px-3 py-2 text-slate-700">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'importacao' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Importação em Lote via Planilha CSV / Excel</h3>
          </div>
          <form onSubmit={handleImportCsv} className="space-y-3">
            <div className="flex items-center gap-3">
              <label htmlFor="imp-ent" className="text-xs font-semibold text-slate-700">Destino:</label>
              <select
                id="imp-ent"
                value={importEntity}
                onChange={(e) => {
                  const ent = e.target.value as 'assets' | 'parts';
                  setImportEntity(ent);
                  setCsvText(
                    ent === 'assets'
                      ? 'TAG;Nome;Fabricante;Modelo;Localizacao;Criticidade\nCOR-PRN-09;Prensa Auxiliar 15T;Atom;S-15;Galpao A;B'
                      : 'Codigo;Descricao;Unidade;Custo;Saldo;Minimo;Localizacao\nPEC-099;Correia Industrial A-42;UN;45.50;10;4;RUA-C-09',
                  );
                }}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs"
              >
                <option value="assets">Equipamentos / Ativos</option>
                <option value="parts">Peças / Estoque</option>
              </select>
            </div>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded border border-slate-300 p-3 font-mono text-xs"
            />
            {permission.create && (
              <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                Processar Importação CSV
              </button>
            )}
          </form>
        </div>
      )}

      {tab === 'empresa' && company && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setMsg('');
            const parsedDays = leadDaysInput
              .split(/[,\s;]+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s) => Number(s))
              .filter((n) => Number.isFinite(n) && n >= 0 && n <= 90);
            try {
              const res = await apiRequest<{ company: CompanySettings }>('/company/settings', {
                method: 'PUT',
                body: JSON.stringify({
                  plannedAlertDays: parsedDays,
                  preventiveMergeWindowDays: Number(mergeWindowInput),
                }),
              });
              setCompany(res.company);
              setMsg('Configurações de alerta da empresa salvas com sucesso.');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Erro ao salvar configurações da empresa.');
            }
          }}
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 max-w-2xl"
        >
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <Building2 className="h-4 w-4 text-blue-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{company.name}</h3>
              <p className="text-xs text-slate-500">
                CNPJ {company.cnpj} · Plano {company.planName} (vence em {formatDateBR(company.subscriptionExpiresAt)})
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="adm-lead-days" className="block text-xs font-semibold text-slate-700">
                Dias de antecedência p/ planejadas
              </label>
              <input
                id="adm-lead-days"
                value={leadDaysInput}
                onChange={(e) => setLeadDaysInput(e.target.value)}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label htmlFor="adm-merge-win" className="block text-xs font-semibold text-slate-700">
                Janela para juntar preventivas (dias)
              </label>
              <input
                id="adm-merge-win"
                type="number"
                min={1}
                max={60}
                value={mergeWindowInput}
                onChange={(e) => setMergeWindowInput(Number(e.target.value))}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>
          {permission.edit && (
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
              Salvar Configurações da Empresa
            </button>
          )}
        </form>
      )}

      <Modal open={userModal} title="Criar Novo Usuário" onClose={() => setUserModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateUser} className="space-y-3">
          <div>
            <label htmlFor="usr-name" className="block text-xs font-semibold text-slate-700">Nome Completo *</label>
            <input id="usr-name" required value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="usr-email" className="block text-xs font-semibold text-slate-700">E-mail *</label>
            <input id="usr-email" type="email" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="usr-pass" className="block text-xs font-semibold text-slate-700">Senha Inicial (mín. 6 caracteres) *</label>
            <input id="usr-pass" type="password" minLength={6} required value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="usr-prof" className="block text-xs font-semibold text-slate-700">Perfil</label>
              <select id="usr-prof" value={userForm.profileId} onChange={(e) => setUserForm({ ...userForm, profileId: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs">
                {data.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="usr-dep" className="block text-xs font-semibold text-slate-700">Departamento</label>
              <input id="usr-dep" value={userForm.department} onChange={(e) => setUserForm({ ...userForm, department: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUserModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Criar Usuário</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
