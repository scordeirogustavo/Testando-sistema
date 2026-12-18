import React, { useEffect, useState } from 'react';
import { Award, CalendarClock, Plus } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { Modal } from '../components/DataTableControls.tsx';
import { formatCurrencyBRL, formatDateBR, type ModulePermission } from '../types.ts';

interface TechRow {
  id: number;
  name: string;
  registrationCode: string;
  specialtyName: string;
  shift: string;
  hourlyCost: number;
  skills: string[];
  openOrdersCount: number;
  completedOrdersCount: number;
  workloadHours: number;
  certifications: Array<{
    id: number;
    code: string;
    name: string;
    expiresAt: string;
    daysLeft: number;
    certStatus: 'vencida' | 'vencendo' | 'valida';
  }>;
}

export function TeamView({ permission }: { permission: ModulePermission }) {
  const [technicians, setTechnicians] = useState<TechRow[]>([]);
  const [schedules, setSchedules] = useState<Array<{
    id: number;
    technicianName: string;
    startDate: string;
    endDate: string;
    shift: string;
    notes: string;
  }>>([]);
  const [specialties, setSpecialties] = useState<Array<{ id: number; name: string }>>([]);
  const [tab, setTab] = useState<'tecnicos' | 'habilidades' | 'plantao'>('tecnicos');

  const [techModal, setTechModal] = useState(false);
  const [techForm, setTechForm] = useState({ name: '', registrationCode: '', specialtyId: 1, shift: '1º Turno', hourlyCost: 65, skillsText: 'Mecânica, Hidráulica' });

  const [certModal, setCertModal] = useState(false);
  const [certForm, setCertForm] = useState({ technicianId: '', code: 'NR-10', name: 'NR-10 Segurança Elétrica', expiresAt: '2027-12-17' });

  const [schedModal, setSchedModal] = useState(false);
  const [schedForm, setSchedForm] = useState({ technicianId: '', startDate: '2026-12-19', endDate: '2026-12-20', shift: 'Plantão Fim de Semana', notes: '' });

  async function loadAll() {
    const res = await apiRequest<{
      technicians: TechRow[];
      schedules: typeof schedules;
      specialties: typeof specialties;
    }>('/team');
    setTechnicians(res.technicians);
    setSchedules(res.schedules);
    setSpecialties(res.specialties);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateTech(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/team/technicians', {
      method: 'POST',
      body: JSON.stringify({
        ...techForm,
        skills: techForm.skillsText.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    });
    setTechModal(false);
    await loadAll();
  }

  async function handleCreateCert(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/team/certifications', { method: 'POST', body: JSON.stringify(certForm) });
    setCertModal(false);
    await loadAll();
  }

  async function handleCreateSched(e: React.FormEvent) {
    e.preventDefault();
    await apiRequest('/team/schedules', { method: 'POST', body: JSON.stringify(schedForm) });
    setSchedModal(false);
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button type="button" onClick={() => setTab('tecnicos')} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'tecnicos' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            Técnicos & Carga ({technicians.length})
          </button>
          <button type="button" onClick={() => setTab('habilidades')} className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'habilidades' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            <Award className="h-3.5 w-3.5" /> Matriz de Habilidades e NRs
          </button>
          <button type="button" onClick={() => setTab('plantao')} className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold ${tab === 'plantao' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
            <CalendarClock className="h-3.5 w-3.5" /> Escala de Plantão
          </button>
        </div>

        <div className="flex items-center gap-2">
          {permission.edit && tab === 'habilidades' && (
            <button type="button" onClick={() => setCertModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Nova Certificação
            </button>
          )}
          {permission.edit && tab === 'plantao' && (
            <button type="button" onClick={() => setSchedModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Nova Escala
            </button>
          )}
          {permission.create && tab === 'tecnicos' && (
            <button type="button" onClick={() => setTechModal(true)} className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Novo Técnico
            </button>
          )}
        </div>
      </div>

      {tab === 'tecnicos' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {technicians.map((t) => {
            const loadPct = Math.min(100, Math.round((t.workloadHours / 40) * 100));
            return (
              <div key={t.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="font-mono text-xs font-semibold text-blue-700">{t.registrationCode}</span>
                    <h3 className="text-base font-semibold text-slate-900">{t.name}</h3>
                    <p className="text-xs text-slate-500">
                      {t.specialtyName} · {t.shift} · {formatCurrencyBRL(t.hourlyCost)}/h
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <p className="font-bold text-slate-900">{t.openOrdersCount} OS abertas</p>
                    <p className="text-slate-500">{t.completedOrdersCount} concluídas</p>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">Carga de Trabalho Semanal</span>
                    <span className="font-mono tabular-nums font-semibold">{t.workloadHours.toFixed(1)}h / 40h</span>
                  </div>
                  <div className="h-2 rounded bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full ${loadPct > 85 ? 'bg-red-600' : loadPct > 60 ? 'bg-amber-500' : 'bg-blue-600'}`}
                      style={{ width: `${Math.max(5, loadPct)}%` }}
                    />
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  <strong>Competências:</strong> {t.skills.join(' · ') || '—'}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'habilidades' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Técnico</th>
                <th className="px-3 py-2.5">Especialidade</th>
                <th className="px-3 py-2.5">Certificações e Vencimentos (NR-10, NR-12, NR-35)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {technicians.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-3 font-medium text-slate-900 whitespace-nowrap">{t.name}</td>
                  <td className="px-3 py-3 text-xs text-slate-600">{t.specialtyName}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-2">
                      {t.certifications.map((c) => (
                        <span
                          key={c.id}
                          className={`rounded border px-2 py-1 text-xs font-medium ${
                            c.certStatus === 'vencida'
                              ? 'border-red-200 bg-red-50 text-red-700'
                              : c.certStatus === 'vencendo'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {c.code} · vence {formatDateBR(c.expiresAt)}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'plantao' && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Técnico Escalado</th>
                <th className="px-3 py-2.5">Período</th>
                <th className="px-3 py-2.5">Turno / Cobertura</th>
                <th className="px-3 py-2.5">Observações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {schedules.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2.5 font-medium text-slate-900">{s.technicianName}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{formatDateBR(s.startDate)} a {formatDateBR(s.endDate)}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-700">{s.shift}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-600">{s.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={techModal} title="Cadastrar Técnico" onClose={() => setTechModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateTech} className="space-y-3">
          <div>
            <label htmlFor="tec-name" className="block text-xs font-semibold text-slate-700">Nome Completo *</label>
            <input id="tec-name" required value={techForm.name} onChange={(e) => setTechForm({ ...techForm, name: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tec-reg" className="block text-xs font-semibold text-slate-700">Matrícula *</label>
              <input id="tec-reg" required value={techForm.registrationCode} onChange={(e) => setTechForm({ ...techForm, registrationCode: e.target.value })} placeholder="TEC-009" className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
            </div>
            <div>
              <label htmlFor="tec-cost" className="block text-xs font-semibold text-slate-700">Custo/Hora (R$)</label>
              <input id="tec-cost" type="number" step="0.5" value={techForm.hourlyCost} onChange={(e) => setTechForm({ ...techForm, hourlyCost: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm tabular-nums" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tec-spec" className="block text-xs font-semibold text-slate-700">Especialidade</label>
              <select id="tec-spec" value={techForm.specialtyId} onChange={(e) => setTechForm({ ...techForm, specialtyId: Number(e.target.value) })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
                {specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="tec-shift" className="block text-xs font-semibold text-slate-700">Turno</label>
              <select id="tec-shift" value={techForm.shift} onChange={(e) => setTechForm({ ...techForm, shift: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
                <option value="1º Turno">1º Turno</option>
                <option value="2º Turno">2º Turno</option>
                <option value="3º Turno">3º Turno</option>
                <option value="Administrativo">Administrativo</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="tec-skills" className="block text-xs font-semibold text-slate-700">Habilidades (separadas por vírgula)</label>
            <input id="tec-skills" value={techForm.skillsText} onChange={(e) => setTechForm({ ...techForm, skillsText: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTechModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar</button>
          </div>
        </form>
      </Modal>

      <Modal open={certModal} title="Registrar Certificação Técnica" onClose={() => setCertModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateCert} className="space-y-3">
          <div>
            <label htmlFor="cert-tech" className="block text-xs font-semibold text-slate-700">Técnico</label>
            <select id="cert-tech" required value={certForm.technicianId} onChange={(e) => setCertForm({ ...certForm, technicianId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="cert-code" className="block text-xs font-semibold text-slate-700">Código</label>
              <input id="cert-code" required value={certForm.code} onChange={(e) => setCertForm({ ...certForm, code: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
            <div className="col-span-2">
              <label htmlFor="cert-name" className="block text-xs font-semibold text-slate-700">Certificação</label>
              <input id="cert-name" required value={certForm.name} onChange={(e) => setCertForm({ ...certForm, name: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label htmlFor="cert-exp" className="block text-xs font-semibold text-slate-700">Data de Validade</label>
            <input id="cert-exp" type="date" required value={certForm.expiresAt} onChange={(e) => setCertForm({ ...certForm, expiresAt: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCertModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar</button>
          </div>
        </form>
      </Modal>

      <Modal open={schedModal} title="Nova Escala de Plantão" onClose={() => setSchedModal(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateSched} className="space-y-3">
          <div>
            <label htmlFor="sch-tech" className="block text-xs font-semibold text-slate-700">Técnico</label>
            <select id="sch-tech" required value={schedForm.technicianId} onChange={(e) => setSchedForm({ ...schedForm, technicianId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm">
              <option value="">Selecione...</option>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sch-start" className="block text-xs font-semibold text-slate-700">Início</label>
              <input id="sch-start" type="date" required value={schedForm.startDate} onChange={(e) => setSchedForm({ ...schedForm, startDate: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
            <div>
              <label htmlFor="sch-end" className="block text-xs font-semibold text-slate-700">Fim</label>
              <input id="sch-end" type="date" required value={schedForm.endDate} onChange={(e) => setSchedForm({ ...schedForm, endDate: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label htmlFor="sch-notes" className="block text-xs font-semibold text-slate-700">Cobertura / Notas</label>
            <input id="sch-notes" value={schedForm.notes} onChange={(e) => setSchedForm({ ...schedForm, notes: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSchedModal(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancelar</button>
            <button type="submit" className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Salvar</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
