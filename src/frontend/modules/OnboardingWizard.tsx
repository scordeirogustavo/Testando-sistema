import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Cpu,
  Layers,
  MapPin,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import type { EquipmentType } from '../types.ts';

interface OnboardingStatus {
  onboardingCompleted: boolean;
  onboardingStep: number;
  counts: {
    areas: number;
    equipmentTypes: number;
    assets: number;
    technicians: number;
    preventivePlans: number;
  };
}

const STEPS = [
  { num: 1, title: 'Áreas da Planta', icon: MapPin },
  { num: 2, title: 'Tipos de Equipamento', icon: Layers },
  { num: 3, title: 'Equipamentos', icon: Cpu },
  { num: 4, title: 'Equipe Técnica', icon: Users },
  { num: 5, title: 'Primeiro Plano', icon: CalendarCheck2 },
];

export function OnboardingWizard({
  companyName,
  onClose,
  onCompleted,
}: {
  companyName: string;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const [step, setStep] = useState(1);
  const [counts, setCounts] = useState<OnboardingStatus['counts']>({
    areas: 0,
    equipmentTypes: 0,
    assets: 0,
    technicians: 0,
    preventivePlans: 0,
  });
  const [areas, setAreas] = useState<Array<{ id: number; name: string }>>([]);
  const [types, setTypes] = useState<EquipmentType[]>([]);
  const [assets, setAssets] = useState<Array<{ id: number; tag: string; name: string }>>([]);
  const [specialties, setSpecialties] = useState<Array<{ id: number; name: string }>>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Form states per step
  const [areaCode, setAreaCode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeDesc, setTypeDesc] = useState('');
  const [assetTag, setAssetTag] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetTypeId, setAssetTypeId] = useState('');
  const [assetAreaId, setAssetAreaId] = useState('');
  const [techName, setTechName] = useState('');
  const [techReg, setTechReg] = useState('');
  const [techSpecId, setTechSpecId] = useState('');
  const [planAssetId, setPlanAssetId] = useState('');
  const [planTitle, setPlanTitle] = useState('Inspeção e Lubrificação Mensal');
  const [planDate, setPlanDate] = useState('2026-12-28');

  async function refreshStatus() {
    try {
      const [status, assetsRes, typesRes, teamRes] = await Promise.all([
        apiRequest<OnboardingStatus>('/onboarding/status'),
        apiRequest<{
          assets: Array<{ id: number; tag: string; name: string; hierarchyLevel: string }>;
          areas: Array<{ id: number; name: string }>;
        }>('/assets'),
        apiRequest<{ equipmentTypes: EquipmentType[] }>('/equipment-types'),
        apiRequest<{ specialties: Array<{ id: number; name: string }> }>('/team'),
      ]);
      setCounts(status.counts);
      setAreas(assetsRes.areas);
      setTypes(typesRes.equipmentTypes);
      setAssets(assetsRes.assets.filter((a) => a.hierarchyLevel === 'maquina'));
      setSpecialties(teamRes.specialties);
      if (!assetAreaId && assetsRes.areas[0]) setAssetAreaId(String(assetsRes.areas[0].id));
      if (!assetTypeId && typesRes.equipmentTypes[0]) setAssetTypeId(String(typesRes.equipmentTypes[0].id));
      if (!techSpecId && teamRes.specialties[0]) setTechSpecId(String(teamRes.specialties[0].id));
      if (!planAssetId && assetsRes.assets.find((a) => a.hierarchyLevel === 'maquina')) {
        setPlanAssetId(String(assetsRes.assets.find((a) => a.hierarchyLevel === 'maquina')!.id));
      }
      return status;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    refreshStatus().then((st) => {
      if (st?.onboardingStep) setStep(st.onboardingStep);
    });
  }, []);

  async function saveProgress(nextStep: number, completed = false) {
    await apiRequest('/onboarding/progress', {
      method: 'PATCH',
      body: JSON.stringify({ step: nextStep, completed }),
    });
  }

  async function handleAddArea(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiRequest('/admin/catalogs/areas', {
        method: 'POST',
        body: JSON.stringify({ code: areaCode.toUpperCase(), name: areaName, description: '' }),
      });
      setAreaCode('');
      setAreaName('');
      setMessage('Área cadastrada com sucesso.');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar área.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddType(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiRequest('/equipment-types', {
        method: 'POST',
        body: JSON.stringify({
          name: typeName,
          description: typeDesc,
          color: '#2563EB',
          customFields: [
            { key: 'potencia', label: 'Potência', unit: 'CV', type: 'number' },
            { key: 'tensao', label: 'Tensão', unit: 'V', type: 'text' },
          ],
          defaultPlans: [],
        }),
      });
      setTypeName('');
      setTypeDesc('');
      setMessage('Tipo de equipamento cadastrado.');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar tipo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiRequest('/assets', {
        method: 'POST',
        body: JSON.stringify({
          tag: assetTag.toUpperCase(),
          name: assetName,
          hierarchyLevel: 'maquina',
          equipmentTypeId: assetTypeId ? Number(assetTypeId) : null,
          areaId: assetAreaId ? Number(assetAreaId) : null,
          criticality: 'A',
          status: 'operando',
          applyDefaultPlans: true,
        }),
      });
      setAssetTag('');
      setAssetName('');
      setMessage('Equipamento cadastrado com sucesso.');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar equipamento.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTech(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiRequest('/team/technicians', {
        method: 'POST',
        body: JSON.stringify({
          name: techName,
          registrationCode: techReg.toUpperCase(),
          specialtyId: techSpecId ? Number(techSpecId) : 1,
          shift: '1º Turno',
          hourlyCost: 65,
        }),
      });
      setTechName('');
      setTechReg('');
      setMessage('Técnico adicionado à equipe.');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar técnico.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPlan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await apiRequest('/preventives', {
        method: 'POST',
        body: JSON.stringify({
          assetId: Number(planAssetId),
          title: planTitle,
          routeType: 'preventiva',
          frequencyKind: 'mensal',
          frequencyType: 'dias',
          intervalValue: 30,
          estimatedHours: 2,
          nextExecutionAt: planDate,
          tasks: ['Inspeção visual geral', 'Lubrificação e limpeza', 'Reaperto de fixadores'],
        }),
      });
      setMessage('Primeiro plano preventivo criado.');
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar plano.');
    } finally {
      setBusy(false);
    }
  }

  async function goToStep(next: number) {
    setError('');
    setMessage('');
    setStep(next);
    await saveProgress(next, false).catch(() => {});
  }

  async function finishOnboarding() {
    setBusy(true);
    try {
      await saveProgress(5, true);
      onCompleted();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4">
      <div className="w-full max-w-3xl max-h-[94dvh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 bg-slate-900 text-white rounded-t-xl">
          <div>
            <p className="text-xs font-semibold text-blue-300 uppercase tracking-wide">
              Implantação Guiada
            </p>
            <h2 className="font-display text-lg font-bold">
              Configuração Inicial · {companyName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar assistente"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-50 px-2 py-2 gap-1 sm:px-4 sm:py-3 sm:gap-2">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const done = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => goToStep(s.num)}
                aria-label={s.title}
                aria-current={active ? 'step' : undefined}
                className={`flex flex-col items-center gap-1 rounded-md p-2 text-center transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : done
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="hidden text-[11px] font-semibold leading-tight min-[480px]:block">{s.title}</span>
              </button>
            );
          })}
        </div>

        <div className="p-4 space-y-4 sm:p-6">
          {message && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" /> {message}
            </div>
          )}
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {step === 1 && (
            <form onSubmit={handleAddArea} className="space-y-3">
              <p className="text-sm text-slate-700">
                Passo 1: Cadastre as áreas produtivas da planta. Total atual: <strong>{counts.areas}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  placeholder="Código (ex: PROD)"
                  value={areaCode}
                  onChange={(e) => setAreaCode(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
                <input
                  required
                  placeholder="Nome da Área (ex: Produção Linha 1)"
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  className="sm:col-span-2 rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Adicionar Área
              </button>
            </form>
          )}

          {step === 2 && (
            <form onSubmit={handleAddType} className="space-y-3">
              <p className="text-sm text-slate-700">
                Passo 2: Cadastre os tipos de equipamento (ex.: Compressor, Prensa, Esteira). Total atual: <strong>{counts.equipmentTypes}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Nome do Tipo (ex: Compressor)"
                  value={typeName}
                  onChange={(e) => setTypeName(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  placeholder="Descrição breve"
                  value={typeDesc}
                  onChange={(e) => setTypeDesc(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Adicionar Tipo de Equipamento
              </button>
            </form>
          )}

          {step === 3 && (
            <form onSubmit={handleAddAsset} className="space-y-3">
              <p className="text-sm text-slate-700">
                Passo 3: Cadastre os equipamentos da fábrica. Total atual: <strong>{counts.assets}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="TAG (ex: CMP-01)"
                  value={assetTag}
                  onChange={(e) => setAssetTag(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
                <input
                  required
                  placeholder="Nome do Equipamento"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <select
                  value={assetTypeId}
                  onChange={(e) => setAssetTypeId(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Sem tipo específico</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                <select
                  value={assetAreaId}
                  onChange={(e) => setAssetAreaId(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Selecione a área...</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Adicionar Equipamento
              </button>
            </form>
          )}

          {step === 4 && (
            <form onSubmit={handleAddTech} className="space-y-3">
              <p className="text-sm text-slate-700">
                Passo 4: Cadastre os técnicos da equipe de manutenção. Total atual: <strong>{counts.technicians}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  placeholder="Nome completo"
                  value={techName}
                  onChange={(e) => setTechName(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Matrícula (ex: TEC-101)"
                  value={techReg}
                  onChange={(e) => setTechReg(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
                <select
                  value={techSpecId}
                  onChange={(e) => setTechSpecId(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  {specialties.map((sp) => (
                    <option key={sp.id} value={sp.id}>{sp.name}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Adicionar Técnico
              </button>
            </form>
          )}

          {step === 5 && (
            <form onSubmit={handleAddPlan} className="space-y-3">
              <p className="text-sm text-slate-700">
                Passo 5: Crie o primeiro plano preventivo da planta. Total atual: <strong>{counts.preventivePlans}</strong>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  required
                  value={planAssetId}
                  onChange={(e) => setPlanAssetId(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Selecione o equipamento...</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.tag} — {a.name}</option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Título do Plano"
                  value={planTitle}
                  onChange={(e) => setPlanTitle(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="date"
                  value={planDate}
                  onChange={(e) => setPlanDate(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !planAssetId}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Criar Primeiro Plano
              </button>
            </form>
          )}

          <div className="flex items-center justify-between border-t border-slate-200 pt-4 mt-6">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => goToStep(step - 1)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Anterior
            </button>

            {step < 5 ? (
              <button
                type="button"
                onClick={() => goToStep(step + 1)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Próximo Passo <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={finishOnboarding}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" /> Concluir Implantação
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
