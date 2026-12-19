import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Edit2,
  Eye,
  FileText,
  FolderTree,
  Layers,
  Plus,
  Printer,
  QrCode,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal, PaginationBar, SortableTh, TableToolbar } from '../components/DataTableControls.tsx';
import {
  ASSET_STATUS_LABELS,
  formatCurrencyBRL,
  formatDateBR,
  FREQUENCY_KIND_META,
  type DefaultPreventiveTemplate,
  type EquipmentType,
  type ModulePermission,
  type PreventiveFrequencyKind,
  type TechnicalFieldDefinition,
} from '../types.ts';

interface AssetRow {
  id: number;
  parentId: number | null;
  equipmentTypeId?: number | null;
  equipmentTypeName?: string;
  equipmentTypeColor?: string;
  technicalSpecs?: Record<string, string | number>;
  areaId: number | null;
  costCenterId: number | null;
  responsibleId: number | null;
  hierarchyLevel: 'planta' | 'area' | 'linha' | 'maquina' | 'componente';
  tag: string;
  name: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  year: number;
  location: string;
  criticality: 'A' | 'B' | 'C';
  status: 'operando' | 'parado' | 'em_manutencao' | 'desativado';
  operatingHours: number;
  acquisitionValue: number;
  areaName: string;
  costCenterName: string;
  parentTag: string | null;
  responsibleName: string;
  ordersCount: number;
  totalCost: number;
}

interface AssetDossier {
  asset: AssetRow;
  qrSvg: string;
  children: AssetRow[];
  documents: Array<{ id: number; title: string; docType: string; fileUrl: string; createdAt: string }>;
  spareParts: Array<{ id: number; standardQty: number; part: { id: number; code: string; description: string; balance: number; unit: string } }>;
  workOrders: Array<{ id: number; code: string; orderType: string; status: string; openedAt: string; downtimeHours: number; totalCost: number; description: string }>;
  preventivePlans: Array<{ id: number; code: string; title: string; nextExecutionAt: string; intervalValue: number; frequencyType: string }>;
  metrics: { mtbf: number; mttr: number; availabilityPercent: number; failureCount: number };
  totalCost: number;
  totalDowntime: number;
}

export function AssetsView({ permission }: { permission: ModulePermission }) {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<Array<EquipmentType & { assetsCount?: number }>>([]);
  const [areas, setAreas] = useState<Array<{ id: number; name: string }>>([]);
  const [costCenters, setCostCenters] = useState<Array<{ id: number; code: string; name: string }>>([]);
  const [partsCatalog, setPartsCatalog] = useState<Array<{ id: number; code: string; description: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [viewMode, setViewMode] = useState<'tabela' | 'agrupado' | 'arvore' | 'tipos'>('tabela');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [critFilter, setCritFilter] = useState('');
  const [sortKey, setSortKey] = useState('tag');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AssetRow | null>(null);
  const [form, setForm] = useState({
    tag: '',
    name: '',
    equipmentTypeId: '' as string,
    technicalSpecs: {} as Record<string, string | number>,
    applyDefaultPlans: true,
    hierarchyLevel: 'maquina' as AssetRow['hierarchyLevel'],
    parentId: 104,
    areaId: 1,
    costCenterId: 1,
    manufacturer: '',
    model: '',
    serialNumber: '',
    year: 2026,
    location: '',
    criticality: 'B' as 'A' | 'B' | 'C',
    status: 'operando' as AssetRow['status'],
    operatingHours: 0,
    acquisitionValue: 0,
  });
  const [formError, setFormError] = useState('');

  // Modal Tipos de Equipamento
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<EquipmentType | null>(null);
  const [typeForm, setTypeForm] = useState<{
    name: string;
    description: string;
    color: string;
    customFields: TechnicalFieldDefinition[];
    defaultPlans: DefaultPreventiveTemplate[];
  }>({ name: '', description: '', color: '#2563EB', customFields: [], defaultPlans: [] });
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldUnit, setNewFieldUnit] = useState('');
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanFreq, setNewPlanFreq] = useState<PreventiveFrequencyKind>('mensal');

  // Modal Importação CSV
  const [importOpen, setImportOpen] = useState(false);
  const [csvContent, setCsvContent] = useState('TAG;Nome;Tipo;Fabricante;Modelo;Criticidade\nCMP-NOVA-01;Compressor Parafuso 50HP;Compressor;Schulz;SRP 4050;A');
  const [importResult, setImportResult] = useState<{ imported: number; errors: string[] } | null>(null);

  const [dossier, setDossier] = useState<AssetDossier | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<'manual' | 'esquema_eletrico' | 'foto' | 'desenho' | 'certificado'>('manual');
  const [linkPartId, setLinkPartId] = useState('');

  async function loadData() {
    setLoading(true);
    try {
      const [res, typesRes] = await Promise.all([
        apiRequest<{
          assets: AssetRow[];
          areas: Array<{ id: number; name: string }>;
          costCenters: Array<{ id: number; code: string; name: string }>;
        }>('/assets'),
        apiRequest<{ equipmentTypes: Array<EquipmentType & { assetsCount?: number }> }>('/equipment-types'),
      ]);
      setAssets(res.assets);
      setAreas(res.areas);
      setCostCenters(res.costCenters);
      setEquipmentTypes(typesRes.equipmentTypes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar ativos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    apiRequest<{ parts: Array<{ id: number; code: string; description: string }> }>('/parts')
      .then((r) => setPartsCatalog(r.parts))
      .catch(() => {});
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return assets
      .filter((a) => {
        if (typeFilter && String(a.equipmentTypeId || '') !== typeFilter) return false;
        if (areaFilter && String(a.areaId) !== areaFilter) return false;
        if (statusFilter && a.status !== statusFilter) return false;
        if (critFilter && a.criticality !== critFilter) return false;
        if (q) {
          return (
            a.tag.toLowerCase().includes(q) ||
            a.name.toLowerCase().includes(q) ||
            a.manufacturer.toLowerCase().includes(q) ||
            a.location.toLowerCase().includes(q) ||
            (a.equipmentTypeName || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const av = a[sortKey as keyof AssetRow] ?? '';
        const bv = b[sortKey as keyof AssetRow] ?? '';
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av).localeCompare(String(bv), 'pt-BR');
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [assets, typeFilter, areaFilter, statusFilter, critFilter, search, sortKey, sortDir]);

  const groupedByType = useMemo(() => {
    const map = new Map<string, { name: string; color: string; items: AssetRow[] }>();
    for (const a of filtered.filter((x) => x.hierarchyLevel === 'maquina' || x.equipmentTypeId)) {
      const key = String(a.equipmentTypeId || 'sem-tipo');
      const cur = map.get(key);
      if (cur) cur.items.push(a);
      else map.set(key, { name: a.equipmentTypeName || 'Sem Tipo Definido', color: a.equipmentTypeColor || '#64748B', items: [a] });
    }
    return Array.from(map.values());
  }, [filtered]);

  const selectedFormType = equipmentTypes.find((t) => String(t.id) === form.equipmentTypeId) || null;

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  function handleSort(key: string) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  function openNewModal() {
    setEditing(null);
    setForm({
      tag: '',
      name: '',
      equipmentTypeId: equipmentTypes[0] ? String(equipmentTypes[0].id) : '',
      technicalSpecs: {},
      applyDefaultPlans: true,
      hierarchyLevel: 'maquina',
      parentId: 104,
      areaId: areas[0]?.id || 1,
      costCenterId: costCenters[0]?.id || 1,
      manufacturer: '',
      model: '',
      serialNumber: '',
      year: 2026,
      location: '',
      criticality: 'B',
      status: 'operando',
      operatingHours: 0,
      acquisitionValue: 0,
    });
    setFormError('');
    setFormOpen(true);
  }

  function openEditModal(a: AssetRow) {
    setEditing(a);
    setForm({
      tag: a.tag,
      name: a.name,
      equipmentTypeId: a.equipmentTypeId ? String(a.equipmentTypeId) : '',
      technicalSpecs: { ...(a.technicalSpecs || {}) },
      applyDefaultPlans: false,
      hierarchyLevel: a.hierarchyLevel,
      parentId: a.parentId || 100,
      areaId: a.areaId || areas[0]?.id || 1,
      costCenterId: a.costCenterId || costCenters[0]?.id || 1,
      manufacturer: a.manufacturer,
      model: a.model,
      serialNumber: a.serialNumber,
      year: a.year,
      location: a.location,
      criticality: a.criticality,
      status: a.status,
      operatingHours: a.operatingHours,
      acquisitionValue: a.acquisitionValue,
    });
    setFormError('');
    setFormOpen(true);
  }

  async function handleSaveAsset(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setMessage('');
    if (!form.tag.trim() || !form.name.trim()) {
      setFormError('TAG e Nome do equipamento são obrigatórios.');
      return;
    }
    try {
      const payload = {
        ...form,
        equipmentTypeId: form.equipmentTypeId ? Number(form.equipmentTypeId) : null,
      };
      if (editing) {
        await apiRequest(`/assets/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMessage(`Equipamento ${form.tag.toUpperCase()} atualizado.`);
      } else {
        const res = await apiRequest<{ appliedPlansCount?: number }>('/assets', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMessage(
          res.appliedPlansCount && res.appliedPlansCount > 0
            ? `Equipamento ${form.tag.toUpperCase()} cadastrado e ${res.appliedPlansCount} plano(s) preventivo(s) padrão criado(s) automaticamente!`
            : `Equipamento ${form.tag.toUpperCase()} cadastrado.`,
        );
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar equipamento.');
    }
  }

  function openNewTypeModal() {
    setEditingType(null);
    setTypeForm({ name: '', description: '', color: '#2563EB', customFields: [], defaultPlans: [] });
    setTypeModalOpen(true);
  }

  function openEditTypeModal(t: EquipmentType) {
    setEditingType(t);
    setTypeForm({
      name: t.name,
      description: t.description,
      color: t.color,
      customFields: [...t.customFields],
      defaultPlans: [...t.defaultPlans],
    });
    setTypeModalOpen(true);
  }

  async function handleSaveType(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (editingType) {
        await apiRequest(`/equipment-types/${editingType.id}`, {
          method: 'PUT',
          body: JSON.stringify(typeForm),
        });
      } else {
        await apiRequest('/equipment-types', {
          method: 'POST',
          body: JSON.stringify(typeForm),
        });
      }
      setTypeModalOpen(false);
      setMessage(`Tipo "${typeForm.name}" salvo com sucesso.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar tipo.');
    }
  }

  async function handleDeleteType(id: number) {
    await apiRequest(`/equipment-types/${id}`, { method: 'DELETE' });
    await loadData();
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setImportResult(null);
    try {
      const res = await apiRequest<{ imported: number; errors: string[] }>('/assets/import', {
        method: 'POST',
        body: JSON.stringify({ csvContent }),
      });
      setImportResult(res);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar CSV.');
    }
  }

  async function handleDelete(a: AssetRow) {
    try {
      await apiRequest(`/assets/${a.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir equipamento.');
    }
  }

  async function openDossier(id: number) {
    try {
      const res = await apiRequest<AssetDossier>(`/assets/${id}/dossier`);
      setDossier(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar ficha do ativo.');
    }
  }

  async function handleAddDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!dossier || !docTitle.trim()) return;
    await apiRequest(`/assets/${dossier.asset.id}/documents`, {
      method: 'POST',
      body: JSON.stringify({ title: docTitle, docType }),
    });
    setDocTitle('');
    await openDossier(dossier.asset.id);
  }

  async function handleLinkPart(e: React.FormEvent) {
    e.preventDefault();
    if (!dossier || !linkPartId) return;
    await apiRequest(`/assets/${dossier.asset.id}/spare-parts`, {
      method: 'POST',
      body: JSON.stringify({ partId: Number(linkPartId), standardQty: 1 }),
    });
    setLinkPartId('');
    await openDossier(dossier.asset.id);
  }

  function renderTree(parentId: number | null, depth = 0): React.ReactNode {
    const nodes = assets.filter((a) => a.parentId === parentId);
    if (nodes.length === 0) return null;
    return (
      <ul className={depth > 0 ? 'ml-6 border-l border-slate-200 pl-3 space-y-1.5 mt-1.5' : 'space-y-2'}>
        {nodes.map((node) => {
          const st = ASSET_STATUS_LABELS[node.status] || ASSET_STATUS_LABELS.operando;
          return (
            <li key={node.id}>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 hover:border-blue-300">
                <div className="flex items-center gap-2">
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                  <span className="font-mono text-xs font-semibold text-blue-700">{node.tag}</span>
                  <span className="text-sm font-medium text-slate-900">{node.name}</span>
                  <span className="text-xs text-slate-500 capitalize">({node.hierarchyLevel})</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${st.color}`}>
                    {st.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => openDossier(node.id)}
                    aria-label={`Abrir ficha de ${node.tag}`}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Ficha & QR
                  </button>
                </div>
              </div>
              {renderTree(node.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setViewMode('tabela')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === 'tabela' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Lista
          </button>
          <button
            type="button"
            onClick={() => setViewMode('agrupado')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === 'agrupado' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Layers className="h-3.5 w-3.5" /> Agrupado por Tipo
          </button>
          <button
            type="button"
            onClick={() => setViewMode('arvore')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === 'arvore' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" /> Hierarquia
          </button>
          <button
            type="button"
            onClick={() => setViewMode('tipos')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              viewMode === 'tipos' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Tipos ({equipmentTypes.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {permission.create && viewMode !== 'tipos' && (
            <button
              type="button"
              onClick={() => {
                setImportResult(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" /> Importar CSV
            </button>
          )}
          {permission.create && viewMode === 'tipos' ? (
            <button
              type="button"
              onClick={openNewTypeModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> Novo Tipo
            </button>
          ) : permission.create ? (
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> Novo Equipamento
            </button>
          ) : null}
        </div>
      </div>

      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {viewMode === 'tipos' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {equipmentTypes.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 rounded-full shrink-0 border border-black/10"
                    style={{ backgroundColor: t.color || '#2563EB' }}
                  />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{t.name}</h3>
                    <p className="text-xs text-slate-500">{t.description || 'Tipo de equipamento'}</p>
                  </div>
                </div>
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  {t.assetsCount || 0} eq.
                </span>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-semibold text-slate-700">
                  Campos técnicos ({t.customFields.length}):
                </p>
                <div className="flex flex-wrap gap-1">
                  {t.customFields.length === 0 ? (
                    <span className="text-slate-400">Nenhum campo extra</span>
                  ) : (
                    t.customFields.map((f) => (
                      <span key={f.key} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                        {f.label}{f.unit ? ` (${f.unit})` : ''}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-semibold text-slate-700">
                  Planos preventivos padrão ({t.defaultPlans.length}):
                </p>
                {t.defaultPlans.length === 0 ? (
                  <span className="text-slate-400">Nenhum plano padrão</span>
                ) : (
                  <ul className="space-y-0.5 text-[11px] text-slate-600">
                    {t.defaultPlans.map((dp) => (
                      <li key={dp.id}>
                        • {dp.title} ({FREQUENCY_KIND_META[dp.frequencyKind]?.label || dp.frequencyKind})
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex justify-end gap-1 border-t border-slate-100 pt-2">
                {permission.edit && (
                  <button
                    type="button"
                    onClick={() => openEditTypeModal(t)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Editar
                  </button>
                )}
                {permission.delete && (
                  <button
                    type="button"
                    onClick={() => handleDeleteType(t.id)}
                    className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Excluir
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'agrupado' ? (
        <div className="space-y-4">
          {groupedByType.map((grp) => (
            <div key={grp.name} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: grp.color }} />
                  <h3 className="text-sm font-semibold text-slate-900">{grp.name}</h3>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-600">
                  {grp.items.length} equipamento(s)
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {grp.items.map((a) => {
                  const st = ASSET_STATUS_LABELS[a.status] || ASSET_STATUS_LABELS.operando;
                  return (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-slate-50">
                      <div>
                        <span className="font-mono font-semibold text-blue-700">{a.tag}</span>
                        <span className="ml-2 font-medium text-slate-900">{a.name}</span>
                        <span className="ml-2 text-slate-500">· {a.areaName}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded border px-2 py-0.5 font-medium ${st.color}`}>{st.label}</span>
                        <button
                          type="button"
                          onClick={() => openDossier(a.id)}
                          className="rounded border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Ficha & QR
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'arvore' ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs font-medium text-slate-500 mb-3">
            Planta &gt; Área &gt; Linha &gt; Máquina &gt; Componente
          </p>
          {renderTree(null)}
        </div>
      ) : (
        <>
          <TableToolbar
            search={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            searchPlaceholder="Buscar por TAG, nome, tipo ou localização..."
          >
            <select
              aria-label="Filtrar por tipo de equipamento"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
            >
              <option value="">Todos os tipos</option>
              {equipmentTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por área"
              value={areaFilter}
              onChange={(e) => {
                setAreaFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
            >
              <option value="">Todas as áreas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar por status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
            >
              <option value="">Todos os status</option>
              <option value="operando">Operando</option>
              <option value="parado">Parado</option>
              <option value="em_manutencao">Em Manutenção</option>
              <option value="desativado">Desativado</option>
            </select>
            <select
              aria-label="Filtrar por criticidade"
              value={critFilter}
              onChange={(e) => {
                setCritFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
            >
              <option value="">Criticidade (Todas)</option>
              <option value="A">Criticidade A</option>
              <option value="B">Criticidade B</option>
              <option value="C">Criticidade C</option>
            </select>
          </TableToolbar>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50">
                  <tr>
                    <SortableTh label="TAG" sortKey="tag" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Equipamento / Ativo" sortKey="name" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Nível" sortKey="hierarchyLevel" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Área" sortKey="areaName" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Crit." sortKey="criticality" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Status" sortKey="status" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} />
                    <SortableTh label="Custo OS" sortKey="totalCost" currentSort={sortKey} currentDir={sortDir} onSort={handleSort} align="right" />
                    <th className="px-3 py-2.5 text-right text-xs font-semibold text-slate-600">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">
                        Carregando ativos...
                      </td>
                    </tr>
                  ) : paged.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-sm text-slate-500">
                        Nenhum equipamento encontrado com os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    paged.map((a) => {
                      const st = ASSET_STATUS_LABELS[a.status] || ASSET_STATUS_LABELS.operando;
                      return (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                            {a.tag}
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-medium text-slate-900">{a.name}</p>
                            <p className="text-xs text-slate-500">
                              {a.manufacturer || '—'} {a.model ? `· ${a.model}` : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-xs capitalize text-slate-600">
                            {a.hierarchyLevel}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-700">{a.areaName}</td>
                          <td className="px-3 py-2.5 font-mono text-xs font-bold text-slate-800">
                            {a.criticality}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${st.color}`}>
                              {st.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums font-semibold text-slate-800">
                            {formatCurrencyBRL(a.totalCost)}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openDossier(a.id)}
                                aria-label={`Visualizar ficha e QR de ${a.tag}`}
                                className="rounded p-1.5 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                              >
                                <Eye className="h-4 w-4" />
                              </button>
                              {permission.edit && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(a)}
                                  aria-label={`Editar ${a.tag}`}
                                  className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                >
                                  <Edit2 className="h-4 w-4" />
                                </button>
                              )}
                              {permission.delete && (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(a)}
                                  aria-label={`Excluir ${a.tag}`}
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
            <PaginationBar page={page} totalPages={totalPages} totalItems={filtered.length} onPageChange={setPage} />
          </div>
        </>
      )}

      {/* Modal Cadastro / Edição */}
      <Modal
        open={formOpen}
        title={editing ? `Editar Equipamento · ${editing.tag}` : 'Cadastrar Novo Equipamento'}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSaveAsset} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
            <div>
              <label htmlFor="asset-type" className="block text-xs font-semibold text-blue-900">
                Tipo de Equipamento
              </label>
              <select
                id="asset-type"
                value={form.equipmentTypeId}
                onChange={(e) =>
                  setForm({ ...form, equipmentTypeId: e.target.value, technicalSpecs: {} })
                }
                className="mt-1 w-full rounded-md border border-blue-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Sem tipo específico</option>
                {equipmentTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            {!editing && selectedFormType && selectedFormType.defaultPlans.length > 0 && (
              <div className="flex items-center">
                <label className="flex items-start gap-2 text-xs text-blue-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.applyDefaultPlans}
                    onChange={(e) => setForm({ ...form, applyDefaultPlans: e.target.checked })}
                    className="mt-0.5 rounded border-blue-400 text-blue-600"
                  />
                  <span>
                    <strong>Aplicar os planos de manutenção padrão deste tipo?</strong>
                    <br />
                    Criará automaticamente {selectedFormType.defaultPlans.length} plano(s) preventivo(s).
                  </span>
                </label>
              </div>
            )}
          </div>

          {selectedFormType && selectedFormType.customFields.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              {selectedFormType.customFields.map((field) => (
                <div key={field.key}>
                  <label
                    htmlFor={`spec-${field.key}`}
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {field.label}{field.unit ? ` (${field.unit})` : ''}
                  </label>
                  <input
                    id={`spec-${field.key}`}
                    type={field.type === 'number' ? 'number' : 'text'}
                    value={form.technicalSpecs[field.key] ?? ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        technicalSpecs: {
                          ...form.technicalSpecs,
                          [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                        },
                      })
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="asset-tag" className="block text-xs font-semibold text-slate-700">
                TAG *
              </label>
              <input
                id="asset-tag"
                required
                value={form.tag}
                onChange={(e) => setForm({ ...form, tag: e.target.value })}
                placeholder="Ex: COR-PRN-05"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="asset-name" className="block text-xs font-semibold text-slate-700">
                Nome do Equipamento *
              </label>
              <input
                id="asset-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ex: Prensa Hidráulica 30T"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="asset-level" className="block text-xs font-semibold text-slate-700">
                Nível Hierárquico
              </label>
              <select
                id="asset-level"
                value={form.hierarchyLevel}
                onChange={(e) => setForm({ ...form, hierarchyLevel: e.target.value as AssetRow['hierarchyLevel'] })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="planta">Planta</option>
                <option value="area">Área</option>
                <option value="linha">Linha</option>
                <option value="maquina">Máquina</option>
                <option value="componente">Componente</option>
              </select>
            </div>
            <div>
              <label htmlFor="asset-area" className="block text-xs font-semibold text-slate-700">
                Área
              </label>
              <select
                id="asset-area"
                value={form.areaId}
                onChange={(e) => setForm({ ...form, areaId: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="asset-cc" className="block text-xs font-semibold text-slate-700">
                Centro de Custo
              </label>
              <select
                id="asset-cc"
                value={form.costCenterId}
                onChange={(e) => setForm({ ...form, costCenterId: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {costCenters.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="asset-mfg" className="block text-xs font-semibold text-slate-700">
                Fabricante
              </label>
              <input
                id="asset-mfg"
                value={form.manufacturer}
                onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="asset-model" className="block text-xs font-semibold text-slate-700">
                Modelo
              </label>
              <input
                id="asset-model"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="asset-serial" className="block text-xs font-semibold text-slate-700">
                Número de Série
              </label>
              <input
                id="asset-serial"
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="asset-crit" className="block text-xs font-semibold text-slate-700">
                Criticidade
              </label>
              <select
                id="asset-crit"
                value={form.criticality}
                onChange={(e) => setForm({ ...form, criticality: e.target.value as 'A' | 'B' | 'C' })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="A">A — Alta</option>
                <option value="B">B — Média</option>
                <option value="C">C — Baixa</option>
              </select>
            </div>
            <div>
              <label htmlFor="asset-status" className="block text-xs font-semibold text-slate-700">
                Status
              </label>
              <select
                id="asset-status"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as AssetRow['status'] })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="operando">Operando</option>
                <option value="parado">Parado</option>
                <option value="em_manutencao">Em Manutenção</option>
                <option value="desativado">Desativado</option>
              </select>
            </div>
            <div>
              <label htmlFor="asset-year" className="block text-xs font-semibold text-slate-700">
                Ano
              </label>
              <input
                id="asset-year"
                type="number"
                value={form.year}
                onChange={(e) => setForm({ ...form, year: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="asset-hours" className="block text-xs font-semibold text-slate-700">
                Horímetro (h)
              </label>
              <input
                id="asset-hours"
                type="number"
                value={form.operatingHours}
                onChange={(e) => setForm({ ...form, operatingHours: Number(e.target.value) })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor="asset-loc" className="block text-xs font-semibold text-slate-700">
              Localização Física
            </label>
            <input
              id="asset-loc"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              placeholder="Ex: Galpão A · Setor Corte · Baia 02"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Salvar Equipamento
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Ficha Completa + QR Code */}
      <Modal
        open={Boolean(dossier)}
        title={dossier ? `Ficha do Equipamento · ${dossier.asset.tag}` : ''}
        onClose={() => setDossier(null)}
        maxWidth="max-w-4xl"
      >
        {dossier && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 border-b border-slate-200 pb-5">
              <div className="md:col-span-8 space-y-2">
                <h3 className="text-lg font-semibold text-slate-900">{dossier.asset.name}</h3>
                <p className="text-xs text-slate-600">
                  {dossier.asset.manufacturer} · {dossier.asset.model} · Série:{' '}
                  {dossier.asset.serialNumber || '—'} · Ano {dossier.asset.year}
                </p>
                <p className="text-xs text-slate-600">
                  Área: <strong>{dossier.asset.areaName}</strong> · CC:{' '}
                  {dossier.asset.costCenterName} · Local: {dossier.asset.location}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3">
                  <div className="rounded-md border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">MTBF</p>
                    <p className="font-mono text-sm font-bold tabular-nums">
                      {dossier.metrics.mtbf.toFixed(1)} h
                    </p>
                  </div>
                  <div className="rounded-md border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">MTTR</p>
                    <p className="font-mono text-sm font-bold tabular-nums">
                      {dossier.metrics.mttr.toFixed(2)} h
                    </p>
                  </div>
                  <div className="rounded-md border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Horas Paradas</p>
                    <p className="font-mono text-sm font-bold tabular-nums">
                      {dossier.totalDowntime.toFixed(1)} h
                    </p>
                  </div>
                  <div className="rounded-md border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">Custo Acumulado</p>
                    <p className="font-mono text-sm font-bold tabular-nums text-blue-700">
                      {formatCurrencyBRL(dossier.totalCost)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="md:col-span-4 flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
                  <QrCode className="h-4 w-4 text-blue-600" /> Etiqueta QR Code
                </div>
                {dossier.qrSvg && (
                  <div
                    className="bg-white p-2 rounded border border-slate-200"
                    dangerouslySetInnerHTML={{ __html: dossier.qrSvg }}
                  />
                )}
                <span className="mt-2 font-mono text-[11px] font-semibold text-slate-700">
                  {dossier.asset.tag}
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 no-print"
                >
                  <Printer className="h-3.5 w-3.5" /> Imprimir Ficha
                </button>
              </div>
            </div>

            {/* Peças de Reposição + Documentos */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Peças de Reposição Vinculadas ({dossier.spareParts.length})
                </h4>
                <ul className="space-y-1.5 text-xs">
                  {dossier.spareParts.map((sp) => (
                    <li
                      key={sp.id}
                      className="flex items-center justify-between rounded border border-slate-200 px-3 py-2"
                    >
                      <span>
                        <strong className="font-mono">{sp.part.code}</strong> · {sp.part.description}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        Saldo: {sp.part.balance} {sp.part.unit}
                      </span>
                    </li>
                  ))}
                </ul>
                {permission.edit && (
                  <form onSubmit={handleLinkPart} className="mt-2 flex gap-2">
                    <select
                      aria-label="Vincular peça de reposição"
                      value={linkPartId}
                      onChange={(e) => setLinkPartId(e.target.value)}
                      className="flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      <option value="">Selecionar peça para vincular...</option>
                      {partsCatalog.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.description}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Vincular
                    </button>
                  </form>
                )}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Documentos Técnicos e Fotos ({dossier.documents.length})
                </h4>
                <ul className="space-y-1.5 text-xs">
                  {dossier.documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex items-center justify-between rounded border border-slate-200 px-3 py-2"
                    >
                      <span className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-blue-600" />
                        {doc.title}
                      </span>
                      <span className="text-slate-500 capitalize">{doc.docType}</span>
                    </li>
                  ))}
                </ul>
                {permission.edit && (
                  <form onSubmit={handleAddDocument} className="mt-2 flex gap-2">
                    <input
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="Título do manual/foto..."
                      className="flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
                    />
                    <select
                      aria-label="Tipo de documento"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value as typeof docType)}
                      className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                    >
                      <option value="manual">Manual</option>
                      <option value="esquema_eletrico">Esquema Elétrico</option>
                      <option value="foto">Foto</option>
                      <option value="certificado">Certificado</option>
                    </select>
                    <button
                      type="submit"
                      className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Anexar
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Histórico de OS */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2">
                Histórico de Ordens de Serviço e Paradas ({dossier.workOrders.length})
              </h4>
              <div className="max-h-56 overflow-auto rounded border border-slate-200">
                <table className="w-full min-w-[36rem] text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">OS</th>
                      <th className="px-3 py-2">Abertura</th>
                      <th className="px-3 py-2">Descrição</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Parada</th>
                      <th className="px-3 py-2 text-right">Custo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dossier.workOrders.map((wo) => (
                      <tr key={wo.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-blue-700">{wo.code}</td>
                        <td className="px-3 py-2 font-mono">{formatDateBR(wo.openedAt)}</td>
                        <td className="px-3 py-2 truncate max-w-[240px]">{wo.description}</td>
                        <td className="px-3 py-2 capitalize">{wo.status.replace('_', ' ')}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {wo.downtimeHours.toFixed(1)} h
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatCurrencyBRL(wo.totalCost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Criar / Editar Tipo de Equipamento */}
      <Modal
        open={typeModalOpen}
        title={editingType ? `Editar Tipo · ${editingType.name}` : 'Novo Tipo de Equipamento'}
        onClose={() => setTypeModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveType} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-3">
              <label htmlFor="type-name" className="block text-xs font-semibold text-slate-700">Nome do Tipo *</label>
              <input
                id="type-name"
                required
                value={typeForm.name}
                onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
                placeholder="Ex: Compressor"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="type-color" className="block text-xs font-semibold text-slate-700">Cor</label>
              <input
                id="type-color"
                type="color"
                value={typeForm.color}
                onChange={(e) => setTypeForm({ ...typeForm, color: e.target.value })}
                className="mt-1 h-9 w-full rounded border border-slate-300 p-0.5"
              />
            </div>
          </div>
          <div>
            <label htmlFor="type-desc" className="block text-xs font-semibold text-slate-700">Descrição</label>
            <input
              id="type-desc"
              value={typeForm.description}
              onChange={(e) => setTypeForm({ ...typeForm, description: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <p className="text-xs font-semibold text-slate-800">Campos técnicos personalizáveis</p>
            <div className="flex flex-wrap gap-1.5">
              {typeForm.customFields.map((f, idx) => (
                <span key={f.key} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs">
                  {f.label}{f.unit ? ` (${f.unit})` : ''}
                  <button
                    type="button"
                    onClick={() =>
                      setTypeForm((prev) => ({
                        ...prev,
                        customFields: prev.customFields.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-red-500 font-bold ml-1"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                placeholder="Nome do campo (ex: Pressão)"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                placeholder="Unidade (bar)"
                value={newFieldUnit}
                onChange={(e) => setNewFieldUnit(e.target.value)}
                className="w-28 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newFieldLabel.trim()) return;
                  const key = newFieldLabel
                    .trim()
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^a-z0-9]+/g, '_');
                  setTypeForm((prev) => ({
                    ...prev,
                    customFields: [
                      ...prev.customFields,
                      { key, label: newFieldLabel.trim(), unit: newFieldUnit.trim(), type: 'text' },
                    ],
                  }));
                  setNewFieldLabel('');
                  setNewFieldUnit('');
                }}
                className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                + Campo
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <p className="text-xs font-semibold text-slate-800">Planos de manutenção padrão</p>
            <ul className="space-y-1 text-xs">
              {typeForm.defaultPlans.map((dp, idx) => (
                <li key={dp.id} className="flex items-center justify-between rounded border border-slate-200 bg-white px-2.5 py-1.5">
                  <span>
                    <strong>{dp.title}</strong> · {FREQUENCY_KIND_META[dp.frequencyKind]?.label || dp.frequencyKind}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setTypeForm((prev) => ({
                        ...prev,
                        defaultPlans: prev.defaultPlans.filter((_, i) => i !== idx),
                      }))
                    }
                    className="text-red-600 text-xs font-semibold"
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <input
                placeholder="Título do plano padrão"
                value={newPlanTitle}
                onChange={(e) => setNewPlanTitle(e.target.value)}
                className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <select
                value={newPlanFreq}
                onChange={(e) => setNewPlanFreq(e.target.value as PreventiveFrequencyKind)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                {(Object.keys(FREQUENCY_KIND_META) as PreventiveFrequencyKind[]).map((fk) => (
                  <option key={fk} value={fk}>{FREQUENCY_KIND_META[fk].label}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!newPlanTitle.trim()) return;
                  setTypeForm((prev) => ({
                    ...prev,
                    defaultPlans: [
                      ...prev.defaultPlans,
                      {
                        id: `tpl-${Date.now()}`,
                        title: newPlanTitle.trim(),
                        routeType: 'preventiva',
                        frequencyKind: newPlanFreq,
                        intervalValue: FREQUENCY_KIND_META[newPlanFreq].defaultDays,
                        estimatedHours: 2,
                        tasks: ['Inspeção geral e limpeza', 'Verificação de apertos e vazamentos'],
                        plannedParts: [],
                      },
                    ],
                  }));
                  setNewPlanTitle('');
                }}
                className="rounded bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                + Plano
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setTypeModalOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar Tipo</button>
          </div>
        </form>
      </Modal>

      {/* Modal Importação CSV */}
      <Modal open={importOpen} title="Importar Equipamentos via CSV (com coluna Tipo)" onClose={() => setImportOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={handleImportCsv} className="space-y-4">
          <p className="text-xs text-slate-600">
            Separe as colunas por ponto e vírgula (<code>;</code>). Formato:{' '}
            <code>TAG;Nome;Tipo;Fabricante;Modelo;Criticidade</code>. Se o tipo corresponder a um cadastro existente, será vinculado automaticamente.
          </p>
          <textarea
            rows={7}
            value={csvContent}
            onChange={(e) => setCsvContent(e.target.value)}
            className="w-full rounded-md border border-slate-300 p-3 font-mono text-xs"
          />
          {importResult && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
              <p className="font-semibold">{importResult.imported} equipamento(s) importado(s) com sucesso.</p>
              {importResult.errors.length > 0 && (
                <ul className="text-red-700 list-disc ml-4">
                  {importResult.errors.map((err, i) => <li key={i}>{err}</li>)}
                </ul>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={() => setImportOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Fechar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Importar CSV</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
