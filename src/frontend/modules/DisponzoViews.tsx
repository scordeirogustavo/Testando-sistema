import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  FileText,
  Gauge,
  History,
  Package,
  Pause,
  PenLine,
  Play,
  Plug,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Timer,
  Trash2,
  Tv,
  Upload,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import { HelpButton } from '../components/Help.tsx';

/**
 * Telas novas do Disponzo (portadas da prévia aprovada):
 * Agenda, tela simples do operador, detalhe/execução da OS, Painel TV,
 * Relatórios, Integrações e Administração extra (permissões individuais,
 * tela dos operadores, unidades, instrumentos, contratos, importação,
 * auditoria).
 *
 * Os contratos novos usam tipos soltos (`any`) de propósito, para não
 * depender de backend/types enquanto o backend evolui em paralelo.
 * Ajuda só via HelpButton — instrução nunca tampa a tela.
 */

// ---------------------------------------------------------------- helpers

type Features = Record<string, boolean> | string[] | null | undefined;

/** Só bloqueia quando a função veio explicitamente desligada. */
function hasFeature(features: Features, key: string): boolean {
  if (!features) return true;
  if (Array.isArray(features)) return features.includes(key);
  return features[key] !== false;
}

function errMsg(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return 'Algo deu errado. Tente de novo.';
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Chave local AAAA-MM-DD (sem deslocamento de fuso). */
function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseKey(key: string): Date {
  const [y, m, day] = key.slice(0, 10).split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, day || 1);
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

/** Segunda-feira da semana da data. */
function startOfWeek(d: Date): Date {
  const day = (d.getDay() + 6) % 7;
  return addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -day);
}

function fmtDate(value: unknown): string {
  if (!value) return '—';
  const raw = String(value).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('pt-BR');
}

function fmtDateTime(value: unknown): string {
  if (!value) return '—';
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return fmtDate(value);
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtMoney(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtNumber(value: unknown, suffix = ''): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${suffix}`;
}

function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

const TYPE_LABELS: Record<string, string> = {
  preventiva: 'Preventiva',
  corretiva_emergencial: 'Corretiva emergencial',
  corretiva_planejada: 'Corretiva planejada',
  corretiva: 'Corretiva',
  preditiva: 'Preditiva',
  inspecao: 'Inspeção',
  lubrificacao: 'Lubrificação',
  melhoria: 'Melhoria',
  parada_programada: 'Parada programada',
};

const TYPE_STYLES: Record<string, { dot: string; chip: string }> = {
  preventiva: { dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  corretiva_emergencial: { dot: 'bg-red-500', chip: 'bg-red-50 text-red-800 border-red-200' },
  corretiva_planejada: { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  corretiva: { dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  preditiva: { dot: 'bg-violet-500', chip: 'bg-violet-50 text-violet-800 border-violet-200' },
  inspecao: { dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-800 border-sky-200' },
  lubrificacao: { dot: 'bg-teal-500', chip: 'bg-teal-50 text-teal-800 border-teal-200' },
  melhoria: { dot: 'bg-indigo-500', chip: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  parada_programada: { dot: 'bg-slate-500', chip: 'bg-slate-100 text-slate-700 border-slate-300' },
};

function typeStyle(type: unknown) {
  return TYPE_STYLES[String(type ?? '')] ?? { dot: 'bg-slate-400', chip: 'bg-slate-100 text-slate-700 border-slate-300' };
}

function typeLabel(type: unknown): string {
  const key = String(type ?? '');
  return TYPE_LABELS[key] ?? (key ? key.replace(/_/g, ' ') : 'Serviço');
}

const STATUS_LABELS: Record<string, string> = {
  aberta: 'Aberta',
  planejada: 'Planejada',
  programada: 'Programada',
  em_execucao: 'Em execução',
  pausada: 'Pausada',
  aguardando_peca: 'Aguardando peça',
  aguardando_terceiro: 'Aguardando terceiro',
  aguardando_parecer: 'Aguardando parecer',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
};

function statusLabel(status: unknown): string {
  const key = String(status ?? '');
  return STATUS_LABELS[key] ?? (key ? key.replace(/_/g, ' ') : '—');
}

function isDone(event: any): boolean {
  return event?.status === 'concluida' || event?.status === 'cancelada';
}

function Notice({ children, tone = 'amber' }: { children: React.ReactNode; tone?: 'amber' | 'red' | 'emerald' | 'slate' }) {
  const tones = {
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    red: 'border-red-200 bg-red-50 text-red-800',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    slate: 'border-slate-200 bg-slate-50 text-slate-600',
  };
  return <p className={`rounded-xl border px-3 py-2 text-sm ${tones[tone]}`}>{children}</p>;
}

const inputCls =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 disabled:text-slate-400';
const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500';
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300';
const ghostBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

// ------------------------------------------------------------------ Agenda

export interface AgendaViewProps {
  features?: Features;
  profileSlug?: string;
  isOwner?: boolean;
}

type AgendaMode = 'mes' | 'semana' | 'dia';

export function AgendaView({ features, profileSlug, isOwner }: AgendaViewProps) {
  const [mode, setMode] = useState<AgendaMode>('mes');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [selectedDay, setSelectedDay] = useState<string>(() => dateKey(new Date()));
  const [events, setEvents] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [assetFilter, setAssetFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openWorkOrderId, setOpenWorkOrderId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const range = useMemo(() => {
    if (mode === 'dia') {
      const day = parseKey(selectedDay);
      return { from: dateKey(day), to: dateKey(day) };
    }
    if (mode === 'semana') {
      const start = startOfWeek(cursor);
      return { from: dateKey(start), to: dateKey(addDays(start, 6)) };
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = startOfWeek(first);
    return { from: dateKey(start), to: dateKey(addDays(start, 41)) };
  }, [mode, cursor, selectedDay]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ from: range.from, to: range.to });
    if (unitFilter) params.set('unitId', unitFilter);
    if (typeFilter) params.set('type', typeFilter);
    if (assetFilter) params.set('assetId', assetFilter);
    apiRequest<any>(`/agenda?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        setEvents(Array.isArray(data?.events) ? data.events : []);
        if (Array.isArray(data?.units)) setUnits(data.units);
        if (Array.isArray(data?.assets)) setAssets(data.assets);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to, typeFilter, assetFilter, unitFilter, reloadKey]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const event of events) {
      const key = String(event?.date ?? event?.scheduledAt ?? '').slice(0, 10);
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const todayKey = dateKey(new Date());
  const periodLabel =
    mode === 'mes'
      ? cursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      : mode === 'semana'
        ? `${fmtDate(range.from)} a ${fmtDate(range.to)}`
        : parseKey(selectedDay).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  function move(direction: 1 | -1) {
    if (mode === 'mes') {
      setCursor((c) => new Date(c.getFullYear(), c.getMonth() + direction, 1));
    } else if (mode === 'semana') {
      setCursor((c) => addDays(c, direction * 7));
    } else {
      const next = addDays(parseKey(selectedDay), direction);
      setSelectedDay(dateKey(next));
      setCursor(next);
    }
  }

  function goToday() {
    const now = new Date();
    setCursor(now);
    setSelectedDay(dateKey(now));
  }

  function pickDay(key: string) {
    setSelectedDay(key);
    setCursor(parseKey(key));
  }

  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [cursor]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursor);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursor]);

  const dayEvents = eventsByDay.get(selectedDay) ?? [];

  function eventCard(event: any) {
    const clickable = Boolean(event?.workOrderId);
    return (
      <button
        key={String(event?.id ?? `${event?.workOrderId}-${event?.date}-${event?.title}`)}
        type="button"
        disabled={!clickable}
        onClick={() => clickable && setOpenWorkOrderId(Number(event.workOrderId))}
        className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left transition enabled:hover:border-emerald-300 enabled:hover:shadow-sm disabled:cursor-default"
      >
        <span className="flex items-start gap-2">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${typeStyle(event?.type).dot}`} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-800">{event?.title ?? 'Serviço'}</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">
              {[event?.assetTag, event?.assetName].filter(Boolean).join(' · ') || 'Sem equipamento'}
              {event?.responsibleName ? ` · ${event.responsibleName}` : ''}
            </span>
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${typeStyle(event?.type).chip}`}>
                {typeLabel(event?.type)}
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {statusLabel(event?.status)}
              </span>
              {event?.priority === 'critica' || event?.priority === 'emergencial' ? (
                <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
                  Crítico
                </span>
              ) : null}
            </span>
          </span>
        </span>
      </button>
    );
  }

  function dayCell(day: Date, compact: boolean) {
    const key = dateKey(day);
    const dayList = eventsByDay.get(key) ?? [];
    const inMonth = day.getMonth() === cursor.getMonth();
    const isToday = key === todayKey;
    const isSelected = key === selectedDay;
    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        aria-label={`Dia ${fmtDate(key)}, ${dayList.length} serviço(s)`}
        onClick={() => pickDay(key)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            pickDay(key);
          }
        }}
        className={`cursor-pointer rounded-xl border p-1.5 text-left align-top transition sm:p-2 ${
          compact ? 'min-h-16 sm:min-h-24' : 'min-h-28'
        } ${isSelected ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-200' : 'border-slate-200 bg-white hover:border-slate-300'} ${
          inMonth || !compact ? '' : 'opacity-45'
        }`}
      >
        <span
          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
            isToday ? 'bg-emerald-600 text-white' : 'text-slate-700'
          }`}
        >
          {day.getDate()}
        </span>
        {/* Celular: só os pontinhos por tipo */}
        <span className="mt-1 flex flex-wrap gap-1 sm:hidden">
          {dayList.slice(0, 6).map((event, i) => (
            <span key={i} className={`h-2 w-2 rounded-full ${typeStyle(event?.type).dot}`} />
          ))}
          {dayList.length > 6 ? <span className="text-[10px] font-bold text-slate-500">+{dayList.length - 6}</span> : null}
        </span>
        {/* Tablet/computador: nomezinhos clicáveis */}
        <span className="mt-1 hidden space-y-1 sm:block">
          {dayList.slice(0, 3).map((event) => (
            <button
              key={String(event?.id ?? event?.workOrderId ?? event?.title)}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                pickDay(key);
                if (event?.workOrderId) setOpenWorkOrderId(Number(event.workOrderId));
              }}
              className={`block w-full truncate rounded-md border px-1.5 py-0.5 text-left text-[11px] font-semibold ${typeStyle(event?.type).chip}`}
            >
              {event?.assetTag ? `${event.assetTag} · ` : ''}
              {event?.title ?? typeLabel(event?.type)}
            </button>
          ))}
          {dayList.length > 3 ? (
            <span className="block text-[11px] font-semibold text-slate-500">+{dayList.length - 3} serviço(s)</span>
          ) : null}
        </span>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <CalendarDays className="h-6 w-6 text-emerald-600" /> Agenda
          </h1>
          <HelpButton topic="agenda" />
        </div>
        <div className="flex rounded-xl border border-slate-300 bg-white p-1" role="tablist" aria-label="Visão da agenda">
          {(
            [
              ['mes', 'Mês'],
              ['semana', 'Semana'],
              ['dia', 'Dia'],
            ] as Array<[AgendaMode, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                mode === value ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => move(-1)} aria-label="Período anterior" className={`${ghostBtn} px-3`}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button type="button" onClick={goToday} className={ghostBtn}>
          Hoje
        </button>
        <button type="button" onClick={() => move(1)} aria-label="Próximo período" className={`${ghostBtn} px-3`}>
          <ChevronRight className="h-5 w-5" />
        </button>
        <span className="text-sm font-bold capitalize text-slate-800">{periodLabel}</span>
        {loading ? <span className="text-xs text-slate-400">Carregando…</span> : null}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label>
          <span className={labelCls}>Tipo</span>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={inputCls}>
            <option value="">Todos os tipos</option>
            {Object.keys(TYPE_LABELS).map((key) => (
              <option key={key} value={key}>
                {TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelCls}>Equipamento</span>
          <select value={assetFilter} onChange={(e) => setAssetFilter(e.target.value)} className={inputCls}>
            <option value="">Todos os equipamentos</option>
            {assets.map((asset) => (
              <option key={String(asset?.id)} value={String(asset?.id)}>
                {[asset?.tag, asset?.name].filter(Boolean).join(' · ') || `Equipamento ${asset?.id}`}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelCls}>Unidade</span>
          <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)} className={inputCls}>
            <option value="">Todas as unidades</option>
            {units.map((unit) => (
              <option key={String(unit?.id)} value={String(unit?.id)}>
                {unit?.name ?? `Unidade ${unit?.id}`}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <Notice tone="red">{error}</Notice> : null}

      {mode === 'mes' ? (
        <>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => (
              <span key={d} className="pb-1 text-center text-[11px] font-bold uppercase tracking-wide text-slate-400">
                {d}
              </span>
            ))}
            {monthCells.map((day) => dayCell(day, true))}
          </div>
          <section className="space-y-2">
            <h2 className="text-sm font-bold text-slate-800">
              {parseKey(selectedDay).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
              <span className="ml-2 font-medium text-slate-400">
                {dayEvents.length === 0 ? 'nenhum serviço' : `${dayEvents.length} serviço(s)`}
              </span>
            </h2>
            {dayEvents.length === 0 ? (
              <Notice tone="slate">Nada programado neste dia.</Notice>
            ) : (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">{dayEvents.map(eventCard)}</div>
            )}
          </section>
        </>
      ) : null}

      {mode === 'semana' ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
          {weekDays.map((day) => {
            const key = dateKey(day);
            const list = eventsByDay.get(key) ?? [];
            return (
              <section
                key={key}
                className={`space-y-2 rounded-xl border p-2 ${
                  key === todayKey ? 'border-emerald-400 bg-emerald-50/50' : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <button type="button" onClick={() => pickDay(key)} className="w-full text-left">
                  <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {day.toLocaleDateString('pt-BR', { weekday: 'short' })}
                  </span>
                  <span className={`text-base font-bold ${key === todayKey ? 'text-emerald-700' : 'text-slate-800'}`}>
                    {day.getDate()}
                    {key === todayKey ? ' · hoje' : ''}
                  </span>
                </button>
                {list.length === 0 ? (
                  <p className="text-xs text-slate-400">Sem serviços</p>
                ) : (
                  list.map(eventCard)
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      {mode === 'dia' ? (
        <section className="space-y-2">
          {dayEvents.length === 0 ? (
            <Notice tone="slate">Nada programado neste dia.</Notice>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">{dayEvents.map(eventCard)}</div>
          )}
        </section>
      ) : null}

      {openWorkOrderId !== null ? (
        <WorkOrderDetailModal
          workOrderId={openWorkOrderId}
          features={features}
          profileSlug={profileSlug}
          isOwner={isOwner}
          onClose={() => setOpenWorkOrderId(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------- Detalhe / execução da OS

export interface WorkOrderDetailModalProps {
  workOrderId: number;
  features?: Features;
  profileSlug?: string;
  isOwner?: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

const FAILURE_CODES = [
  'MEC-DESGASTE',
  'MEC-QUEBRA',
  'ELE-FALHA',
  'ELE-CURTO',
  'HID-VAZAMENTO',
  'PNE-VAZAMENTO',
  'LUB-FALTA',
  'SEN-FALHA',
  'OPERACIONAL',
  'SEM-DEFEITO',
  'OUTRO',
];

export function WorkOrderDetailModal({
  workOrderId,
  features,
  profileSlug,
  isOwner = false,
  onClose,
  onChanged,
}: WorkOrderDetailModalProps) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [safety, setSafety] = useState({ loto: false, epi: false, areaIsolated: false });
  const [instrumentId, setInstrumentId] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [showPause, setShowPause] = useState(false);
  const [assumePrompt, setAssumePrompt] = useState(false);

  const [partId, setPartId] = useState('');
  const [partQty, setPartQty] = useState('1');

  const [report, setReport] = useState({
    technicalReport: '',
    failureCode: '',
    fiveWhys: ['', '', '', '', ''],
    receiverName: '',
    noPartsUsedConfirmed: false,
    downtimeStartedAt: '',
    downtimeEndedAt: '',
    downtimeImpact: '',
  });
  const [signatureDrawn, setSignatureDrawn] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [reschedule, setReschedule] = useState({ newDate: '', reason: '', responsibleId: '' });
  const [showReschedule, setShowReschedule] = useState(false);
  const [history, setHistory] = useState<any[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [hourMeter, setHourMeter] = useState('');
  const [sensor, setSensor] = useState({ vibrationMmS: '', temperatureC: '' });

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<any>(`/work-orders/${workOrderId}/detail`);
      setDetail(data);
      const wo = data?.workOrder ?? {};
      setReport((prev) => ({
        ...prev,
        technicalReport: prev.technicalReport || wo.technicalReport || '',
        failureCode: prev.failureCode || wo.failureCode || '',
        fiveWhys:
          prev.fiveWhys.some(Boolean) || !Array.isArray(wo.fiveWhys)
            ? prev.fiveWhys
            : [...wo.fiveWhys, '', '', '', '', ''].slice(0, 5),
        receiverName: prev.receiverName || wo.signature?.receiverName || '',
      }));
      if (wo.asset?.hourMeter !== undefined && wo.asset?.hourMeter !== null) {
        setHourMeter(String(wo.asset.hourMeter));
      }
    } catch (e) {
      if (navigator.onLine) setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [workOrderId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const wo: any = detail?.workOrder ?? {};
  const asset: any = wo.asset ?? {};
  const checklist: any[] = Array.isArray(wo.checklist) ? wo.checklist : [];
  const parts: any[] = Array.isArray(detail?.parts) ? detail.parts : [];
  const instruments: any[] = Array.isArray(detail?.instruments) ? detail.instruments : [];
  const technicians: any[] = Array.isArray(detail?.technicians) ? detail.technicians : [];
  const partMoves: any[] = Array.isArray(wo.partMoves) ? wo.partMoves : [];
  const photos: any[] = Array.isArray(wo.photos) ? wo.photos : [];
  const status = String(wo.status ?? '');
  const done = status === 'concluida' || status === 'cancelada';
  const running = status === 'em_execucao';
  const paused = status === 'pausada';
  const started = running || paused || status === 'aguardando_parecer' || done;

  const effectiveFeatures: Features = features ?? detail?.features;
  const isMechanic = !profileSlug || profileSlug === 'tecnico' || profileSlug === 'mecanico';
  const canExecute = (isOwner || isMechanic) && hasFeature(effectiveFeatures, 'executar_servico');
  const canChecklist = canExecute && hasFeature(effectiveFeatures, 'checklist');
  const canReport = canExecute && hasFeature(effectiveFeatures, 'parecer_tecnico');
  const canReschedule = (isOwner || hasFeature(effectiveFeatures, 'reagendar')) && !done;
  const executeBlockedReason = !canExecute
    ? !isMechanic && !isOwner
      ? 'Só o mecânico executa o serviço.'
      : 'Execução não liberada para você. Fale com o gestor.'
    : '';

  const critical =
    wo.priority === 'critica' ||
    wo.priority === 'emergencial' ||
    wo.safetyCritical === true ||
    asset.criticality === 'alta' ||
    asset.criticality === 'critica';
  const safetyOk = !critical || (safety.loto && safety.epi && safety.areaIsolated);

  const selectedInstrument = instruments.find((i) => String(i?.id) === instrumentId);
  const instrumentExpired = Boolean(
    selectedInstrument?.calibrationDueAt &&
      String(selectedInstrument.calibrationDueAt).slice(0, 10) < dateKey(new Date()),
  );

  const checkedCount = checklist.filter((item) => item?.checked).length;
  const checklistComplete = checklist.length === 0 || checkedCount === checklist.length;

  // Cronômetro ao vivo: soma os trechos fechados e, se estiver rodando,
  // o trecho aberto — pausas ficam de fora naturalmente.
  const elapsedSeconds = useMemo(() => {
    const logs: any[] = Array.isArray(wo.laborLogs) ? wo.laborLogs : [];
    let seconds = 0;
    let hasOpen = false;
    for (const log of logs) {
      const start = log?.startedAt ? new Date(log.startedAt).getTime() : NaN;
      if (Number.isNaN(start)) continue;
      if (log?.endedAt) {
        seconds += Math.max(0, (new Date(log.endedAt).getTime() - start) / 1000);
      } else if (running) {
        hasOpen = true;
        seconds += Math.max(0, (nowMs - start) / 1000);
      }
    }
    if (seconds === 0 && !hasOpen && Number(wo.executionHours) > 0) {
      seconds = Number(wo.executionHours) * 3600;
    }
    return seconds;
  }, [wo.laborLogs, wo.executionHours, running, nowMs]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  async function act(key: string, fn: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    setError('');
    try {
      const result: any = await fn();
      after?.();
      if (result?.offlineQueued) setError(result.message);
      else await load();
      onChanged?.();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy('');
    }
  }

  async function execution(action: 'start' | 'pause' | 'resume' | 'finish', confirmAssume = false) {
    setBusy(action);
    setError('');
    try {
      const result: any = await apiRequest(`/work-orders/${workOrderId}/execution`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          reason: action === 'pause' ? pauseReason.trim() : undefined,
          safetyPermit:
            action === 'start' && critical
              ? { critical: true, loto: safety.loto, epi: safety.epi, areaIsolated: safety.areaIsolated }
              : undefined,
          instrumentId: action === 'start' && instrumentId ? Number(instrumentId) : undefined,
          confirmAssume: confirmAssume || undefined,
        }),
      });
      setAssumePrompt(false);
      setShowPause(false);
      setPauseReason('');
      if (result?.offlineQueued) {
        setError(result.message);
        setDetail((prev:any)=>prev?{...prev,workOrder:{...prev.workOrder,status:action==='start'||action==='resume'?'em_execucao':action==='pause'?'pausada':'aguardando_parecer',executionStartedAt:prev.workOrder?.executionStartedAt||new Date().toISOString()}}:prev);
      } else await load();
      onChanged?.();
    } catch (e) {
      const message = errMsg(e);
      // Serviço de outra pessoa: pede confirmação curta para assumir.
      if (!confirmAssume && /assum|respons[aá]vel|outro/i.test(message)) {
        setAssumePrompt(true);
      }
      setError(message);
    } finally {
      setBusy('');
    }
  }

  async function toggleChecklist(item: any) {
    const next = !item?.checked;
    setDetail((prev: any) =>
      prev
        ? {
            ...prev,
            workOrder: {
              ...prev.workOrder,
              checklist: (prev.workOrder?.checklist ?? []).map((c: any) =>
                c?.id === item?.id ? { ...c, checked: next } : c,
              ),
            },
          }
        : prev,
    );
    try {
      await apiRequest(`/work-orders/${workOrderId}/checklist/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ checked: next }),
      });
      onChanged?.();
    } catch (e) {
      setError(errMsg(e));
      await load();
    }
  }

  function uploadPhoto(kind: 'defeito' | 'servico_pronto', file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void act(`photo-${kind}`, () =>
        apiRequest(`/work-orders/${workOrderId}/photos`, {
          method: 'POST',
          body: JSON.stringify({ kind, dataUrl: String(reader.result ?? '') }),
        }),
      );
    };
    reader.readAsDataURL(file);
  }

  function canvasPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function drawSignature(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = canvasPoint(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!drawingRef.current) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      drawingRef.current = true;
    } else {
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    setSignatureDrawn(true);
  }

  function clearSignature() {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDrawn(false);
  }

  async function submitReport() {
    if (!report.technicalReport.trim()) {
      setError('Escreva o parecer: o que foi feito no serviço.');
      return;
    }
    if (partMoves.length === 0 && !report.noPartsUsedConfirmed) {
      setError('Confirme que nenhuma peça foi usada, ou registre a peça no bloco 1.');
      return;
    }
    if (report.downtimeStartedAt && report.downtimeEndedAt && report.downtimeEndedAt < report.downtimeStartedAt) {
      setError('O fim da parada não pode ser antes do início.');
      return;
    }
    await act('report', () =>
      apiRequest(`/work-orders/${workOrderId}/report`, {
        method: 'POST',
        body: JSON.stringify({
          technicalReport: report.technicalReport.trim(),
          failureCode: report.failureCode.trim() || undefined,
          fiveWhys: report.fiveWhys.map((w) => w.trim()),
          signature:
            signatureDrawn || report.receiverName.trim()
              ? {
                  receiverName: report.receiverName.trim(),
                  dataUrl: signatureDrawn ? (canvasRef.current?.toDataURL('image/png') ?? '') : '',
                }
              : undefined,
          noPartsUsedConfirmed: report.noPartsUsedConfirmed,
          downtimeStartedAt: report.downtimeStartedAt
            ? new Date(report.downtimeStartedAt).toISOString()
            : undefined,
          downtimeEndedAt: report.downtimeEndedAt ? new Date(report.downtimeEndedAt).toISOString() : undefined,
          downtimeImpact: report.downtimeImpact || undefined,
        }),
      }),
    );
  }

  async function submitReschedule() {
    if (!reschedule.newDate) {
      setError('Escolha a nova data do serviço.');
      return;
    }
    if (!reschedule.reason.trim()) {
      setError('O motivo do reagendamento é obrigatório.');
      return;
    }
    await act(
      'reschedule',
      () =>
        apiRequest(`/work-orders/${workOrderId}/reschedule`, {
          method: 'POST',
          body: JSON.stringify({
            newDate: reschedule.newDate,
            reason: reschedule.reason.trim(),
            responsibleId: reschedule.responsibleId ? Number(reschedule.responsibleId) : undefined,
          }),
        }),
      () => {
        setShowReschedule(false);
        setReschedule({ newDate: '', reason: '', responsibleId: '' });
        setHistory(null);
      },
    );
  }

  async function toggleHistory() {
    const next = !showHistory;
    setShowHistory(next);
    if (next && history === null) {
      try {
        const data = await apiRequest<any>(`/work-orders/${workOrderId}/reschedule-history`);
        setHistory(Array.isArray(data?.history) ? data.history : []);
      } catch (e) {
        setError(errMsg(e));
        setHistory([]);
      }
    }
  }

  const selectedPart = parts.find((p) => String(p?.id) === partId);
  const partQtyNumber = Number(partQty);
  const partOverBalance =
    selectedPart && Number.isFinite(partQtyNumber) && partQtyNumber > Number(selectedPart.balance ?? 0);

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Detalhe do serviço">
      <button type="button" aria-label="Fechar" className="fixed inset-0 bg-slate-900/55" onClick={onClose} />
      <div className="relative mx-auto my-0 min-h-full w-full max-w-6xl bg-slate-50 shadow-2xl sm:my-4 sm:min-h-0 sm:rounded-2xl">
        <header className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:rounded-t-2xl sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
              <span>{wo.code ?? `OS ${workOrderId}`}</span>
              <span className={`rounded-full border px-2 py-0.5 ${typeStyle(wo.type).chip}`}>{typeLabel(wo.type)}</span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600">
                {statusLabel(status)}
              </span>
              {critical ? (
                <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-bold text-red-700">Crítico</span>
              ) : null}
            </p>
            <h2 className="mt-1 truncate text-lg font-bold text-slate-900">{wo.title ?? 'Serviço'}</h2>
            <p className="truncate text-sm text-slate-500">
              {[asset.tag, asset.name].filter(Boolean).join(' · ') || 'Equipamento'}
              {detail?.responsibleName || wo.responsibleName
                ? ` · Responsável: ${detail?.responsibleName ?? wo.responsibleName}`
                : ''}
              {wo.scheduledAt || wo.date ? ` · ${fmtDate(wo.scheduledAt ?? wo.date)}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-mono text-base font-bold tabular-nums ${
                running ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
              }`}
              aria-label={`Tempo de execução ${fmtClock(elapsedSeconds)}`}
            >
              <Timer className="h-5 w-5" /> {fmtClock(elapsedSeconds)}
            </span>
            <HelpButton topic="executar-servico" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar detalhe"
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          {loading ? <Notice tone="slate">Carregando o serviço…</Notice> : null}
          {error ? <Notice tone="red">{error}</Notice> : null}
          {executeBlockedReason && !done ? <Notice>{executeBlockedReason} Você pode ver tudo, mas não executar.</Notice> : null}
          {assumePrompt ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="flex-1">Este serviço está com outra pessoa. Quer assumir a execução?</span>
              <button type="button" className={primaryBtn} disabled={busy !== ''} onClick={() => void execution('start', true)}>
                Assumir e iniciar
              </button>
              <button type="button" className={ghostBtn} onClick={() => setAssumePrompt(false)}>
                Não
              </button>
            </div>
          ) : null}

          {/* Barra de execução: iniciar → pausar/retomar → finalizar */}
          {!done ? (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              {critical && !started ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="flex items-center gap-2 text-sm font-bold text-red-800">
                    <ShieldAlert className="h-5 w-5" /> Trava de segurança — serviço crítico
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        ['loto', 'Energia bloqueada (LOTO)'],
                        ['epi', 'EPI colocado'],
                        ['areaIsolated', 'Área isolada'],
                      ] as Array<[keyof typeof safety, string]>
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex cursor-pointer items-center gap-2 rounded-xl border border-red-200 bg-white px-3 py-3 text-sm font-semibold text-slate-800"
                      >
                        <input
                          type="checkbox"
                          checked={safety[key]}
                          disabled={!canExecute}
                          onChange={(e) => setSafety((s) => ({ ...s, [key]: e.target.checked }))}
                          className="h-5 w-5 accent-red-600"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {!safetyOk ? <p className="mt-2 text-xs font-medium text-red-700">Confirme os três itens para liberar o início.</p> : null}
                </div>
              ) : null}

              {!started && instruments.length > 0 ? (
                <label className="block max-w-md">
                  <span className={labelCls}>Instrumento de medição (opcional)</span>
                  <select value={instrumentId} onChange={(e) => setInstrumentId(e.target.value)} className={inputCls}>
                    <option value="">Nenhum instrumento</option>
                    {instruments.map((instrument) => {
                      const expired =
                        instrument?.calibrationDueAt &&
                        String(instrument.calibrationDueAt).slice(0, 10) < dateKey(new Date());
                      return (
                        <option key={String(instrument?.id)} value={String(instrument?.id)} disabled={Boolean(expired)}>
                          {[instrument?.code, instrument?.name].filter(Boolean).join(' · ')}
                          {instrument?.calibrationDueAt ? ` — calibração até ${fmtDate(instrument.calibrationDueAt)}` : ''}
                          {expired ? ' (VENCIDA)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {instrumentExpired ? (
                    <span className="mt-1 block text-xs font-bold text-red-700">
                      Calibração vencida: este instrumento não pode ser usado.
                    </span>
                  ) : null}
                </label>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {!started ? (
                  <button
                    type="button"
                    disabled={!canExecute || !safetyOk || instrumentExpired || busy !== ''}
                    onClick={() => void execution('start')}
                    className={`${primaryBtn} min-h-14 flex-1 px-6 text-base sm:flex-none`}
                  >
                    <Play className="h-6 w-6" /> Iniciar serviço
                  </button>
                ) : null}
                {running ? (
                  <>
                    <button
                      type="button"
                      disabled={!canExecute || busy !== ''}
                      onClick={() => setShowPause((v) => !v)}
                      className={`${ghostBtn} min-h-14 flex-1 px-6 text-base sm:flex-none`}
                    >
                      <Pause className="h-6 w-6" /> Pausar
                    </button>
                    <button
                      type="button"
                      disabled={!canExecute || !checklistComplete || busy !== ''}
                      onClick={() => void execution('finish')}
                      className={`${primaryBtn} min-h-14 flex-1 px-6 text-base sm:flex-none`}
                    >
                      <CheckCircle2 className="h-6 w-6" /> Finalizar
                    </button>
                  </>
                ) : null}
                {paused ? (
                  <button
                    type="button"
                    disabled={!canExecute || busy !== ''}
                    onClick={() => void execution('resume')}
                    className={`${primaryBtn} min-h-14 flex-1 px-6 text-base sm:flex-none`}
                  >
                    <Play className="h-6 w-6" /> Retomar serviço
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!canReschedule}
                  onClick={() => setShowReschedule((v) => !v)}
                  className={`${ghostBtn} min-h-14 px-5 text-base`}
                >
                  <CalendarDays className="h-5 w-5" /> Reagendar
                </button>
                <button type="button" onClick={() => void toggleHistory()} className={`${ghostBtn} min-h-14 px-5 text-base`}>
                  <History className="h-5 w-5" /> Histórico
                </button>
              </div>

              {running && !checklistComplete ? (
                <p className="text-sm font-medium text-amber-700">
                  Marque o checklist inteiro ({checkedCount}/{checklist.length}) para liberar o Finalizar.
                </p>
              ) : null}
              {status === 'aguardando_parecer' ? (
                <p className="text-sm font-medium text-emerald-700">
                  Serviço finalizado. Agora preencha o parecer (bloco 2) para concluir.
                </p>
              ) : null}

              {showPause ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={pauseReason}
                    onChange={(e) => setPauseReason(e.target.value)}
                    placeholder="Motivo da pausa (ex.: aguardando peça)"
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    disabled={!pauseReason.trim() || busy !== ''}
                    onClick={() => void execution('pause')}
                    className={primaryBtn}
                  >
                    Confirmar pausa
                  </button>
                </div>
              ) : null}

              {showReschedule ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="flex items-center gap-1 text-sm font-bold text-slate-800">
                    Reagendar serviço <HelpButton topic="reagendar" />
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label>
                      <span className={labelCls}>Nova data</span>
                      <input
                        type="date"
                        value={reschedule.newDate}
                        onChange={(e) => setReschedule((r) => ({ ...r, newDate: e.target.value }))}
                        className={inputCls}
                      />
                    </label>
                    <label>
                      <span className={labelCls}>Novo responsável (opcional)</span>
                      <select
                        value={reschedule.responsibleId}
                        onChange={(e) => setReschedule((r) => ({ ...r, responsibleId: e.target.value }))}
                        className={inputCls}
                      >
                        <option value="">Manter o atual</option>
                        {technicians.map((tech) => (
                          <option key={String(tech?.id)} value={String(tech?.id)}>
                            {tech?.name ?? `Técnico ${tech?.id}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block">
                    <span className={labelCls}>Motivo (obrigatório)</span>
                    <textarea
                      value={reschedule.reason}
                      onChange={(e) => setReschedule((r) => ({ ...r, reason: e.target.value }))}
                      rows={2}
                      placeholder="Por que o serviço mudou de data?"
                      className={inputCls}
                    />
                  </label>
                  <p className="text-sm font-medium text-slate-600">Reagendado por: você (usuário logado)</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy !== ''} onClick={() => void submitReschedule()} className={primaryBtn}>
                      Confirmar reagendamento
                    </button>
                    <button type="button" onClick={() => setShowReschedule(false)} className={ghostBtn}>
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : null}

              {showHistory ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-sm font-bold text-slate-800">Histórico de reagendamentos</p>
                  {history === null ? (
                    <p className="mt-2 text-sm text-slate-500">Carregando…</p>
                  ) : history.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">Este serviço nunca foi reagendado.</p>
                  ) : (
                    <ol className="mt-3 space-y-0">
                      {history.map((item, i) => (
                        <li key={String(item?.id ?? i)} className="relative border-l-2 border-emerald-200 pb-4 pl-5 last:pb-0">
                          <span className="absolute -left-[7px] top-1 h-3 w-3 rounded-full bg-emerald-500" />
                          <p className="text-sm font-semibold text-slate-800">
                            {fmtDate(item?.previousDate ?? item?.fromDate)} → {fmtDate(item?.newDate ?? item?.toDate)}
                          </p>
                          <p className="text-sm text-slate-600">{item?.reason ?? 'Sem motivo registrado'}</p>
                          <p className="text-xs text-slate-400">
                            Por {item?.rescheduledByName ?? item?.authorName ?? item?.userName ?? 'usuário'} ·{' '}
                            {fmtDateTime(item?.createdAt)}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ) : null}
            </section>
          ) : (
            <Notice tone="emerald">
              {status === 'concluida' ? 'Serviço concluído.' : 'Serviço cancelado.'} Tempo total de execução:{' '}
              {fmtClock(elapsedSeconds)}.
            </Notice>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {/* Bloco 1 — o que será feito */}
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <ClipboardList className="h-5 w-5 text-emerald-600" /> 1. O que será feito
              </h3>
              {wo.description ? <p className="text-sm leading-relaxed text-slate-600">{wo.description}</p> : null}

              <div>
                <div className="flex items-center justify-between text-sm font-semibold text-slate-700">
                  <span>Checklist</span>
                  <span>
                    {checkedCount}/{checklist.length}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: checklist.length ? `${(checkedCount / checklist.length) * 100}%` : '100%' }}
                  />
                </div>
                {checklist.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">Sem checklist neste serviço.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {checklist.map((item) => (
                      <li key={String(item?.id)}>
                        <button
                          type="button"
                          disabled={!canChecklist || !running}
                          onClick={() => void toggleChecklist(item)}
                          aria-pressed={Boolean(item?.checked)}
                          className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-3 text-left text-base font-medium transition ${
                            item?.checked
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 bg-white text-slate-800'
                          } disabled:cursor-not-allowed disabled:opacity-70`}
                        >
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 ${
                              item?.checked ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white text-transparent'
                            }`}
                          >
                            <Check className="h-5 w-5" />
                          </span>
                          <span className={item?.checked ? 'line-through opacity-70' : ''}>{item?.label ?? 'Item'}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!running && !done && checklist.length > 0 ? (
                  <p className="mt-2 text-xs font-medium text-slate-500">Inicie o serviço para marcar o checklist.</p>
                ) : null}
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
                  <Package className="h-4 w-4 text-emerald-600" /> Peças usadas
                </p>
                {partMoves.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-500">Nenhuma peça registrada ainda.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-sm text-slate-700">
                    {partMoves.map((move, i) => (
                      <li key={String(move?.id ?? i)} className="flex justify-between gap-2">
                        <span className="truncate">
                          {[move?.partCode ?? move?.code, move?.description ?? move?.partDescription].filter(Boolean).join(' · ') ||
                            'Peça'}
                        </span>
                        <span className="shrink-0 font-semibold">
                          {fmtNumber(move?.quantity)} {move?.unit ?? ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {!done ? (
                  <div className="mt-3 space-y-2">
                    <select value={partId} onChange={(e) => setPartId(e.target.value)} className={inputCls} aria-label="Peça">
                      <option value="">Escolha a peça…</option>
                      {parts.map((part) => (
                        <option key={String(part?.id)} value={String(part?.id)}>
                          {[part?.code, part?.description].filter(Boolean).join(' · ')} — saldo {fmtNumber(part?.balance)}{' '}
                          {part?.unit ?? ''}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={partQty}
                        onChange={(e) => setPartQty(e.target.value)}
                        aria-label="Quantidade"
                        className={`${inputCls} w-28`}
                      />
                      <button
                        type="button"
                        disabled={!canExecute || !partId || !(partQtyNumber > 0) || Boolean(partOverBalance) || busy !== ''}
                        onClick={() =>
                          void act('part', () =>
                            apiRequest(`/work-orders/${workOrderId}/parts`, {
                              method: 'POST',
                              body: JSON.stringify({ partId: Number(partId), quantity: partQtyNumber }),
                            }),
                          )
                        }
                        className={`${primaryBtn} flex-1`}
                      >
                        Registrar peça usada
                      </button>
                    </div>
                    {partOverBalance ? (
                      <p className="text-xs font-bold text-red-700">
                        Quantidade maior que o saldo ({fmtNumber(selectedPart?.balance)} {selectedPart?.unit ?? ''}).
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-800">
                  <Camera className="h-4 w-4 text-emerald-600" /> Fotos
                </p>
                {photos.length > 0 ? (
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {photos.map((photo, i) => (
                      <figure key={String(photo?.id ?? i)} className="space-y-1">
                        {photo?.dataUrl || photo?.url ? (
                          <img
                            src={photo.dataUrl ?? photo.url}
                            alt={photo?.kind === 'servico_pronto' ? 'Foto do serviço pronto' : 'Foto do defeito'}
                            className="h-20 w-full rounded-lg object-cover"
                          />
                        ) : null}
                        <figcaption className="text-[11px] font-semibold text-slate-500">
                          {photo?.kind === 'servico_pronto' ? 'Serviço pronto' : 'Defeito'}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                ) : null}
                {!done ? (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(
                      [
                        ['defeito', 'Foto do defeito'],
                        ['servico_pronto', 'Foto do pronto'],
                      ] as Array<['defeito' | 'servico_pronto', string]>
                    ).map(([kind, label]) => (
                      <label
                        key={kind}
                        className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-2 py-2 text-center text-sm font-semibold text-slate-700 hover:bg-slate-50 ${
                          !canExecute ? 'pointer-events-none opacity-50' : ''
                        }`}
                      >
                        <Camera className="h-5 w-5 shrink-0" /> {busy === `photo-${kind}` ? 'Enviando…' : label}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={!canExecute}
                          onChange={(e) => {
                            uploadPhoto(kind, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>

            {/* Bloco 2 — parecer do mecânico */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <PenLine className="h-5 w-5 text-emerald-600" /> 2. Parecer do mecânico
              </h3>
              <label className="block">
                <span className={labelCls}>O que foi feito</span>
                <textarea
                  value={report.technicalReport}
                  disabled={done || !canReport}
                  onChange={(e) => setReport((r) => ({ ...r, technicalReport: e.target.value }))}
                  rows={4}
                  placeholder="Descreva o serviço realizado, o que encontrou e como resolveu."
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className={labelCls}>Código da falha</span>
                <input
                  value={report.failureCode}
                  disabled={done || !canReport}
                  onChange={(e) => setReport((r) => ({ ...r, failureCode: e.target.value.toUpperCase() }))}
                  list="disponzo-failure-codes"
                  placeholder="Ex.: MEC-DESGASTE"
                  className={inputCls}
                />
                <datalist id="disponzo-failure-codes">
                  {FAILURE_CODES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
              </label>

              <div>
                <span className={labelCls}>5 porquês (causa raiz)</span>
                <div className="space-y-2">
                  {report.fiveWhys.map((why, i) => (
                    <input
                      key={i}
                      value={why}
                      disabled={done || !canReport}
                      onChange={(e) =>
                        setReport((r) => {
                          const fiveWhys = [...r.fiveWhys];
                          fiveWhys[i] = e.target.value;
                          return { ...r, fiveWhys };
                        })
                      }
                      placeholder={`${i + 1}º por quê?`}
                      className={inputCls}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label>
                  <span className={labelCls}>Parada começou</span>
                  <input
                    type="datetime-local"
                    value={report.downtimeStartedAt}
                    disabled={done || !canReport}
                    onChange={(e) => setReport((r) => ({ ...r, downtimeStartedAt: e.target.value }))}
                    className={inputCls}
                  />
                </label>
                <label>
                  <span className={labelCls}>Parada terminou</span>
                  <input
                    type="datetime-local"
                    value={report.downtimeEndedAt}
                    disabled={done || !canReport}
                    onChange={(e) => setReport((r) => ({ ...r, downtimeEndedAt: e.target.value }))}
                    className={inputCls}
                  />
                </label>
              </div>
              <label className="block">
                <span className={labelCls}>Impacto da parada</span>
                <select
                  value={report.downtimeImpact}
                  disabled={done || !canReport}
                  onChange={(e) => setReport((r) => ({ ...r, downtimeImpact: e.target.value }))}
                  className={inputCls}
                >
                  <option value="">Sem parada / não se aplica</option>
                  <option value="sem_impacto">Sem impacto na produção</option>
                  <option value="parcial">Produção parcial</option>
                  <option value="total">Produção parada</option>
                </select>
              </label>

              {partMoves.length === 0 && !done ? (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={report.noPartsUsedConfirmed}
                    disabled={!canReport}
                    onChange={(e) => setReport((r) => ({ ...r, noPartsUsedConfirmed: e.target.checked }))}
                    className="h-5 w-5 accent-emerald-600"
                  />
                  Nenhuma peça foi usada neste serviço
                </label>
              ) : null}

              <div>
                <span className={labelCls}>Assinatura de quem recebeu</span>
                <canvas
                  ref={canvasRef}
                  width={560}
                  height={180}
                  aria-label="Área para assinar com o dedo ou o mouse"
                  className="h-32 w-full touch-none rounded-xl border border-dashed border-slate-300 bg-white"
                  onPointerDown={(e) => {
                    if (done || !canReport) return;
                    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
                    drawingRef.current = false;
                    drawSignature(e);
                  }}
                  onPointerMove={(e) => {
                    if (drawingRef.current) drawSignature(e);
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                  }}
                  onPointerCancel={() => {
                    drawingRef.current = false;
                  }}
                />
                <div className="mt-2 flex gap-2">
                  <input
                    value={report.receiverName}
                    disabled={done || !canReport}
                    onChange={(e) => setReport((r) => ({ ...r, receiverName: e.target.value }))}
                    placeholder="Nome de quem recebeu"
                    className={`${inputCls} flex-1`}
                  />
                  <button type="button" disabled={done || !signatureDrawn} onClick={clearSignature} className={ghostBtn}>
                    Limpar
                  </button>
                </div>
              </div>

              {!done ? (
                <button
                  type="button"
                  disabled={!canReport || busy !== ''}
                  onClick={() => void submitReport()}
                  className={`${primaryBtn} min-h-14 w-full text-base`}
                >
                  <CheckCircle2 className="h-6 w-6" /> {busy === 'report' ? 'Concluindo…' : 'Concluir com parecer'}
                </button>
              ) : null}
            </section>

            {/* Bloco 3 — equipamento */}
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-2 xl:col-span-1">
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Wrench className="h-5 w-5 text-emerald-600" /> 3. Equipamento
              </h3>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-sm">
                {(
                  [
                    ['Tag', asset.tag],
                    ['Nome', asset.name],
                    ['Tipo', asset.typeName ?? asset.equipmentTypeName ?? asset.type],
                    ['Setor', asset.areaName ?? asset.sector ?? asset.location],
                    ['Criticidade', asset.criticality],
                    ['Situação', asset.status ? statusLabel(asset.status) : undefined],
                    ['Última manutenção', asset.lastMaintenanceAt ? fmtDate(asset.lastMaintenanceAt) : undefined],
                    ['Próxima preventiva', asset.nextPreventiveAt ? fmtDate(asset.nextPreventiveAt) : undefined],
                    ['Garantia até', asset.warrantyUntil ? fmtDate(asset.warrantyUntil) : undefined],
                  ] as Array<[string, unknown]>
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</dt>
                    <dd className="font-semibold capitalize text-slate-800">{value ? String(value) : '—'}</dd>
                  </div>
                ))}
              </dl>

              <div className="border-t border-slate-100 pt-3">
                <span className={labelCls}>Horímetro (horas)</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={hourMeter}
                    onChange={(e) => setHourMeter(e.target.value)}
                    placeholder="Ex.: 12540"
                    className={`${inputCls} flex-1`}
                  />
                  <button
                    type="button"
                    disabled={!asset.id || hourMeter === '' || busy !== ''}
                    onClick={() =>
                      void act('hour-meter', () =>
                        apiRequest(`/assets/${asset.id}/hour-meter`, {
                          method: 'PATCH',
                          body: JSON.stringify({ hourMeter: Number(hourMeter) }),
                        }),
                      )
                    }
                    className={ghostBtn}
                  >
                    <Gauge className="h-4 w-4" /> Salvar
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-violet-200 bg-violet-50 p-3">
                <p className="text-sm font-bold text-violet-900">Sensor simulado (demonstração)</p>
                <p className="mt-0.5 text-xs text-violet-700">
                  Valores de teste para demonstração — não vêm de um sensor real conectado.
                </p>
                {asset.sensorVibrationMmS !== undefined || asset.sensorTemperatureC !== undefined ? (
                  <p className="mt-2 text-sm font-semibold text-violet-900">
                    Vibração {fmtNumber(asset.sensorVibrationMmS, ' mm/s')} · Temperatura{' '}
                    {fmtNumber(asset.sensorTemperatureC, ' °C')}
                  </p>
                ) : null}
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="any"
                    value={sensor.vibrationMmS}
                    onChange={(e) => setSensor((s) => ({ ...s, vibrationMmS: e.target.value }))}
                    placeholder="Vibração mm/s"
                    aria-label="Vibração simulada em mm/s"
                    className={inputCls}
                  />
                  <input
                    type="number"
                    step="any"
                    value={sensor.temperatureC}
                    onChange={(e) => setSensor((s) => ({ ...s, temperatureC: e.target.value }))}
                    placeholder="Temperatura °C"
                    aria-label="Temperatura simulada em graus"
                    className={inputCls}
                  />
                </div>
                <button
                  type="button"
                  disabled={!asset.id || (sensor.vibrationMmS === '' && sensor.temperatureC === '') || busy !== ''}
                  onClick={() =>
                    void act('sensor', () =>
                      apiRequest(`/assets/${asset.id}/sensor-simulation`, {
                        method: 'POST',
                        body: JSON.stringify({
                          vibrationMmS: sensor.vibrationMmS === '' ? undefined : Number(sensor.vibrationMmS),
                          temperatureC: sensor.temperatureC === '' ? undefined : Number(sensor.temperatureC),
                        }),
                      }),
                    )
                  }
                  className={`${ghostBtn} mt-2 w-full`}
                >
                  Registrar leitura simulada
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------ Tela do operador

export interface OperatorHomeViewProps {
  userName?: string;
  features?: Features;
  profileSlug?: string;
  isOwner?: boolean;
  onNavigate?: (module: string) => void;
}

/** Blocos extras que a gestão pode ligar na tela do operador. */
export const OPERATOR_BLOCKS: Array<{ key: string; label: string; aliases: string[] }> = [
  { key: 'proximos7dias', label: 'Próximos 7 dias', aliases: ['next7days', 'proximos_7_dias', 'upcoming'] },
  { key: 'criticosParados', label: 'Críticos parados', aliases: ['stoppedCritical', 'criticos_parados'] },
  { key: 'estoqueBaixo', label: 'Estoque baixo', aliases: ['lowStock', 'estoque_baixo'] },
  { key: 'recado', label: 'Recado da gestão', aliases: ['notice', 'aviso'] },
  { key: 'metaSemana', label: 'Meta da semana', aliases: ['weeklyGoal', 'meta_semana'] },
  { key: 'resumoConcluidos', label: 'Resumo de concluídos', aliases: ['completedSummary', 'resumo_concluidos'] },
  { key: 'atalhos', label: 'Atalhos', aliases: ['shortcuts'] },
];

function blockEnabled(blocks: Record<string, boolean> | undefined, key: string): boolean {
  if (!blocks) return true;
  const meta = OPERATOR_BLOCKS.find((b) => b.key === key);
  const keys = [key, ...(meta?.aliases ?? [])];
  for (const k of keys) {
    if (blocks[k] === false) return false;
    if (blocks[k] === true) return true;
  }
  return true;
}

export function OperatorHomeView({ userName, features, profileSlug, isOwner, onNavigate }: OperatorHomeViewProps) {
  const [events, setEvents] = useState<any[]>([]);
  const [config, setConfig] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [error, setError] = useState('');
  const [openWorkOrderId, setOpenWorkOrderId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const today = new Date();
    const params = new URLSearchParams({
      from: dateKey(addDays(today, -30)),
      to: dateKey(addDays(today, 7)),
    });
    apiRequest<any>(`/agenda?${params.toString()}`)
      .then((data) => {
        if (!cancelled) setEvents(Array.isArray(data?.events) ? data.events : []);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      });
    apiRequest<any>('/company/operator-screen')
      .then((data) => {
        if (!cancelled) setConfig(data);
      })
      .catch(() => {
        if (!cancelled) setConfig(null); // sem configuração: mostra o padrão
      });
    apiRequest<any>('/reports/summary')
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const todayKey = dateKey(new Date());
  const open = events.filter((e) => e?.workOrderId && !isDone(e));
  const overdue = open.filter((e) => String(e?.date ?? e?.scheduledAt ?? '').slice(0, 10) < todayKey);
  const todayList = open.filter((e) => String(e?.date ?? e?.scheduledAt ?? '').slice(0, 10) === todayKey);
  const upcoming = open.filter((e) => String(e?.date ?? e?.scheduledAt ?? '').slice(0, 10) > todayKey);
  const blocks: Record<string, boolean> | undefined = config?.blocks;
  const notice = String(config?.notice ?? '').trim();
  const weeklyGoal = Number(config?.weeklyGoal ?? 0);
  const completedWeek = Number(summary?.completedThisWeek ?? summary?.completedOrders ?? NaN);
  const lowStock: any[] = Array.isArray(summary?.lowStockParts) ? summary.lowStockParts : [];
  const stoppedCritical: any[] = Array.isArray(summary?.stoppedCriticalAssets)
    ? summary.stoppedCriticalAssets
    : open.filter((e) => e?.priority === 'critica' || e?.priority === 'emergencial');

  const firstName = (userName ?? '').trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  function stageLabel(event: any): string {
    if (event?.status === 'em_execucao') return 'Continuar serviço';
    if (event?.status === 'pausada') return 'Retomar serviço';
    if (event?.status === 'aguardando_parecer') return 'Dar o parecer';
    return 'Iniciar serviço';
  }

  function bigCard(event: any, late: boolean) {
    return (
      <article
        key={String(event?.id ?? event?.workOrderId)}
        className={`rounded-2xl border bg-white p-4 shadow-sm ${late ? 'border-red-300' : 'border-slate-200'}`}
      >
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
          <span className={`rounded-full border px-2 py-0.5 ${typeStyle(event?.type).chip}`}>{typeLabel(event?.type)}</span>
          <span>{statusLabel(event?.status)}</span>
          {late ? (
            <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-bold text-red-700">
              Atrasado · {fmtDate(event?.date ?? event?.scheduledAt)}
            </span>
          ) : null}
        </p>
        <h3 className="mt-2 text-lg font-bold leading-snug text-slate-900">{event?.title ?? 'Serviço'}</h3>
        <p className="mt-0.5 text-sm text-slate-500">
          {[event?.assetTag, event?.assetName].filter(Boolean).join(' · ') || 'Equipamento'}
        </p>
        <button
          type="button"
          onClick={() => setOpenWorkOrderId(Number(event.workOrderId))}
          className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-bold text-white transition hover:bg-emerald-700"
        >
          <Play className="h-6 w-6" /> {stageLabel(event)}
        </button>
      </article>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {greeting}
            {firstName ? `, ${firstName}` : ''}!
          </h1>
          <p className="text-sm capitalize text-slate-500">
            {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <HelpButton topic="tela-operador" />
      </header>

      {error ? <Notice tone="red">{error}</Notice> : null}

      {blockEnabled(blocks, 'recado') && notice ? (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-sky-700">Recado da gestão</p>
          <p className="mt-1 text-base font-medium text-sky-900">{notice}</p>
        </div>
      ) : null}

      {overdue.length > 0 ? (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-red-700">
            <AlertTriangle className="h-5 w-5" /> Atrasados ({overdue.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{overdue.map((e) => bigCard(e, true))}</div>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-base font-bold text-slate-900">Serviços de hoje ({todayList.length})</h2>
        {todayList.length === 0 ? (
          <Notice tone="emerald">Nenhum serviço para hoje. Bom trabalho!</Notice>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{todayList.map((e) => bigCard(e, false))}</div>
        )}
      </section>

      {blockEnabled(blocks, 'criticosParados') && stoppedCritical.length > 0 ? (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <h2 className="text-base font-bold text-red-800">Críticos parados</h2>
          <ul className="mt-2 space-y-1 text-sm font-medium text-red-900">
            {stoppedCritical.slice(0, 6).map((item, i) => (
              <li key={String(item?.id ?? i)}>
                {[item?.assetTag ?? item?.tag, item?.assetName ?? item?.name ?? item?.title].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {blockEnabled(blocks, 'proximos7dias') && upcoming.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-slate-900">Próximos serviços</h2>
          <div className="space-y-2">
            {upcoming.slice(0, 7).map((event) => (
              <button
                key={String(event?.id ?? event?.workOrderId)}
                type="button"
                onClick={() => setOpenWorkOrderId(Number(event.workOrderId))}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-emerald-300"
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${typeStyle(event?.type).dot}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-800">{event?.title ?? 'Serviço'}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {[event?.assetTag, event?.assetName].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold text-slate-600">{fmtDate(event?.date ?? event?.scheduledAt)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {blockEnabled(blocks, 'metaSemana') && weeklyGoal > 0 ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-bold text-slate-800">Meta da semana</h2>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {Number.isFinite(completedWeek) ? completedWeek : '—'}
              <span className="text-base font-semibold text-slate-400"> / {weeklyGoal} serviços</span>
            </p>
            {Number.isFinite(completedWeek) ? (
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${Math.min(100, (completedWeek / weeklyGoal) * 100)}%` }}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        {blockEnabled(blocks, 'resumoConcluidos') && summary ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-bold text-slate-800">Resumo de concluídos</h2>
            <p className="mt-1 text-sm text-slate-600">
              {fmtNumber(summary?.completedOrders ?? summary?.completedThisWeek)} serviço(s) concluído(s)
              {summary?.adherence !== undefined ? ` · aderência ${fmtNumber(summary.adherence, '%')}` : ''}
            </p>
          </section>
        ) : null}

        {blockEnabled(blocks, 'estoqueBaixo') && lowStock.length > 0 ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <h2 className="text-sm font-bold text-amber-900">Estoque baixo</h2>
            <ul className="mt-1 space-y-1 text-sm text-amber-900">
              {lowStock.slice(0, 5).map((part, i) => (
                <li key={String(part?.id ?? i)}>
                  {[part?.code, part?.description].filter(Boolean).join(' · ')} — saldo {fmtNumber(part?.balance)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {blockEnabled(blocks, 'atalhos') ? (
        <nav className="grid grid-cols-3 gap-3" aria-label="Atalhos">
          {hasFeature(features, 'agenda') ? (
            <button
              type="button"
              onClick={() => onNavigate?.('agenda')}
              className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-slate-800 shadow-sm hover:border-emerald-300"
            >
              <CalendarDays className="h-7 w-7 text-emerald-600" /> Agenda
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onNavigate?.('notificacoes')}
            className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-slate-800 shadow-sm hover:border-emerald-300"
          >
            <Bell className="h-7 w-7 text-emerald-600" /> Avisos
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('ajuda')}
            className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-slate-800 shadow-sm hover:border-emerald-300"
          >
            <ClipboardList className="h-7 w-7 text-emerald-600" /> Ajuda
          </button>
        </nav>
      ) : null}

      {openWorkOrderId !== null ? (
        <WorkOrderDetailModal
          workOrderId={openWorkOrderId}
          features={features}
          profileSlug={profileSlug}
          isOwner={isOwner}
          onClose={() => setOpenWorkOrderId(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------ Painel TV

export function TvView() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [clock, setClock] = useState(() => new Date());

  const load = useCallback(() => {
    apiRequest<any>('/tv')
      .then((result) => {
        setData(result);
        setError('');
      })
      .catch((e) => setError(errMsg(e)));
  }, []);

  useEffect(() => {
    load();
    const refresh = window.setInterval(load, 60_000);
    const tick = window.setInterval(() => setClock(new Date()), 1000);
    return () => {
      window.clearInterval(refresh);
      window.clearInterval(tick);
    };
  }, [load]);

  function column(title: string, items: any[], accent: string) {
    return (
      <section className="flex min-h-0 flex-col rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
        <h2 className={`text-lg font-bold uppercase tracking-wide ${accent}`}>
          {title} <span className="text-white/50">({items.length})</span>
        </h2>
        <ul className="mt-3 space-y-2 overflow-y-auto">
          {items.length === 0 ? (
            <li className="text-white/50">Nada por aqui.</li>
          ) : (
            items.map((item, i) => (
              <li key={String(item?.id ?? item?.workOrderId ?? i)} className="rounded-xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10">
                <p className="truncate text-base font-bold text-white">{item?.title ?? item?.name ?? 'Serviço'}</p>
                <p className="truncate text-sm text-white/60">
                  {[
                    item?.code,
                    [item?.assetTag ?? item?.tag, item?.assetName ?? item?.name].filter(Boolean).join(' · '),
                    item?.responsibleName,
                    item?.status ? statusLabel(item.status) : null,
                    item?.scheduledAt || item?.date ? fmtDate(item.scheduledAt ?? item.date) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </li>
            ))
          )}
        </ul>
      </section>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col gap-4 bg-slate-950 p-4 text-white sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="flex items-center gap-3 text-2xl font-bold sm:text-3xl">
          <Tv className="h-8 w-8 text-emerald-400" /> Manutenção — painel do dia
        </h1>
        <div className="text-right">
          <p className="font-mono text-3xl font-bold tabular-nums sm:text-4xl">
            {pad(clock.getHours())}:{pad(clock.getMinutes())}
            <span className="text-xl text-white/50">:{pad(clock.getSeconds())}</span>
          </p>
          <p className="text-sm capitalize text-white/60">
            {clock.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
            {data?.updatedAt ? ` · atualizado às ${fmtDateTime(data.updatedAt).slice(-5)}` : ''}
          </p>
        </div>
      </header>
      {error ? (
        <p className="rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 font-medium text-red-200">{error}</p>
      ) : null}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
        {column('Serviços de hoje', Array.isArray(data?.today) ? data.today : [], 'text-emerald-400')}
        {column('Atrasadas', Array.isArray(data?.overdue) ? data.overdue : [], 'text-red-400')}
        {column('Máquinas paradas', Array.isArray(data?.stoppedAssets) ? data.stoppedAssets : [], 'text-amber-400')}
      </main>
      <p className="text-xs text-white/40">Somente leitura · atualiza sozinho a cada minuto</p>
    </div>
  );
}

// ------------------------------------------------------------ Relatórios

const EXPORT_ENTITIES: Array<{ entity: string; label: string }> = [
  { entity: 'work-orders', label: 'Ordens de serviço' },
  { entity: 'assets', label: 'Equipamentos' },
  { entity: 'parts', label: 'Peças' },
  { entity: 'preventives', label: 'Preventivas' },
];

export function ReportView({ features }: { features?: Features }) {
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiRequest<any>('/reports/summary')
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function exportCsv(entity: string) {
    setExporting(entity);
    setError('');
    try {
      const data = await apiRequest<any>(`/exports/${entity}.csv`);
      // O endpoint devolve texto CSV; o apiRequest entrega string ou { error: texto }.
      const text =
        typeof data === 'string'
          ? data
          : typeof data?.csv === 'string'
            ? data.csv
            : typeof data?.content === 'string'
              ? data.content
              : typeof data?.error === 'string'
                ? data.error
                : '';
      if (!text) throw new Error('O servidor não devolveu o arquivo.');
      const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${entity}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setExporting('');
    }
  }

  const indicators: Array<{ label: string; value: string; hint: string }> = [
    {
      label: 'Disponibilidade',
      value: fmtNumber(summary?.availability ?? summary?.availabilityPercent, '%'),
      hint: 'Tempo pronta para trabalhar',
    },
    {
      label: 'MTBF',
      value: fmtNumber(summary?.mtbfHours ?? summary?.mtbf, ' h'),
      hint: 'Tempo médio entre falhas',
    },
    {
      label: 'MTTR',
      value: fmtNumber(summary?.mttrHours ?? summary?.mttr, ' h'),
      hint: 'Tempo médio de reparo',
    },
    {
      label: 'Aderência ao plano',
      value: fmtNumber(summary?.adherence ?? summary?.adherencePercent, '%'),
      hint: 'Preventivas feitas no prazo',
    },
    {
      label: 'Horas de parada',
      value: fmtNumber(summary?.downtimeHours, ' h'),
      hint: 'Paradas registradas no período',
    },
    {
      label: 'Custo de manutenção',
      value: fmtMoney(summary?.totalCost ?? summary?.maintenanceCost),
      hint: 'Peças e serviços no período',
    },
    {
      label: 'Serviços concluídos',
      value: fmtNumber(summary?.completedOrders),
      hint: 'Ordens finalizadas no período',
    },
    {
      label: 'Serviços atrasados',
      value: fmtNumber(summary?.overdueOrders),
      hint: 'Abertos fora do prazo',
    },
  ];

  const costByAsset: any[] = Array.isArray(summary?.costByAsset) ? summary.costByAsset : [];
  const failuresByCode: any[] = Array.isArray(summary?.failuresByCode) ? summary.failuresByCode : [];
  const maxCost = Math.max(1, ...costByAsset.map((row) => Number(row?.totalCost ?? row?.cost ?? 0)));
  const maxFailures = Math.max(1, ...failuresByCode.map((row) => Number(row?.count ?? row?.total ?? 0)));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <FileText className="h-6 w-6 text-emerald-600" /> Relatórios
          </h1>
          <HelpButton topic="indicadores" />
        </div>
        <button type="button" onClick={() => window.print()} className={primaryBtn}>
          <Printer className="h-5 w-5" /> Imprimir
        </button>
      </div>

      {error ? <Notice tone="red">{error}</Notice> : null}
      {loading ? <Notice tone="slate">Carregando o resumo…</Notice> : null}

      <div className="space-y-4 bg-white p-1 print:p-0">
        <h2 className="hidden text-lg font-bold print:block">
          Resumo de manutenção — {new Date().toLocaleDateString('pt-BR')}
        </h2>
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {indicators.map((indicator) => (
            <article key={indicator.label} className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{indicator.label}</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{indicator.value}</p>
              <p className="mt-0.5 text-xs text-slate-500">{indicator.hint}</p>
            </article>
          ))}
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-base font-bold text-slate-900">Custo por equipamento</h2>
            {costByAsset.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Sem custos registrados no período.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {costByAsset.map((row, i) => {
                  const cost = Number(row?.totalCost ?? row?.cost ?? 0);
                  return (
                    <li key={String(row?.assetId ?? i)}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-semibold text-slate-800">
                          {[row?.assetTag ?? row?.tag, row?.assetName ?? row?.name].filter(Boolean).join(' · ') || 'Equipamento'}
                        </span>
                        <span className="shrink-0 font-bold text-slate-900">{fmtMoney(cost)}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(cost / maxCost) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-base font-bold text-slate-900">Falhas por código</h2>
            {failuresByCode.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Nenhuma falha codificada no período.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {failuresByCode.map((row, i) => {
                  const count = Number(row?.count ?? row?.total ?? 0);
                  return (
                    <li key={String(row?.failureCode ?? row?.code ?? i)}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-semibold text-slate-800">
                          {row?.failureCode ?? row?.code ?? row?.label ?? 'Sem código'}
                        </span>
                        <span className="shrink-0 font-bold text-slate-900">{count}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-amber-500" style={{ width: `${(count / maxFailures) * 100}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {hasFeature(features, 'importar_exportar') ? (
        <section className="no-print rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-base font-bold text-slate-900">Exportar planilhas (CSV)</h2>
          <p className="mt-1 text-sm text-slate-500">Baixa um arquivo para abrir no Excel ou na planilha que você usa.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {EXPORT_ENTITIES.map(({ entity, label }) => (
              <button
                key={entity}
                type="button"
                disabled={exporting !== ''}
                onClick={() => void exportCsv(entity)}
                className={ghostBtn}
              >
                <Download className="h-4 w-4" /> {exporting === entity ? 'Baixando…' : label}
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------- Integrações

const FALLBACK_INTEGRATIONS = [
  {
    key: 'erp',
    label: 'ERP da empresa',
    status: 'nao_conectado',
    description: 'Troca de dados com o sistema de gestão (estoque, compras e custos).',
  },
  {
    key: 'sensores',
    label: 'Sensores de máquina',
    status: 'nao_conectado',
    description: 'Vibração e temperatura reais dos equipamentos, sem digitação manual.',
  },
  {
    key: 'api',
    label: 'API pública',
    status: 'nao_conectado',
    description: 'Acesso programático aos dados para outros sistemas da empresa.',
  },
  {
    key: 'webhooks',
    label: 'Webhooks',
    status: 'nao_conectado',
    description: 'Avisos automáticos para outros sistemas quando algo acontece aqui.',
  },
];

export function IntegrationsView() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [secret, setSecret] = useState('');
  const [keyForm, setKeyForm] = useState({ name: '', scopes: [] as string[] });
  const [hookForm, setHookForm] = useState({ name: '', url: '', events: [] as string[] });
  const load = useCallback(async () => {
    try { setData(await apiRequest<any>('/integrations')); } catch (e) { setError(errMsg(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  async function createKey() {
    try {
      const result = await apiRequest<any>('/integrations/api-keys', { method:'POST', body:JSON.stringify(keyForm) });
      setSecret(result.secret); setKeyForm({ name:'', scopes:[] }); await load();
    } catch (e) { setError(errMsg(e)); }
  }
  async function createHook() {
    try {
      const result = await apiRequest<any>('/integrations/webhooks', { method:'POST', body:JSON.stringify(hookForm) });
      setSecret(result.secret); setHookForm({ name:'', url:'', events:[] }); await load();
    } catch (e) { setError(errMsg(e)); }
  }
  const items = data?.items ?? FALLBACK_INTEGRATIONS;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900"><Plug className="h-6 w-6 text-emerald-600" /> Integrações <HelpButton topic="integracoes" /></h1>
        <p className="mt-1 text-sm text-slate-500">API e webhooks reais por empresa. ERP específico e sensores continuam sem conexão automática.</p>
      </div>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {secret && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><p className="text-sm font-bold">Guarde agora — não será mostrado de novo</p><code className="mt-2 block break-all rounded bg-white p-2 text-xs">{secret}</code><button className={ghostBtn} onClick={() => setSecret('')}>Já guardei</button></div>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((item:any) => { const connected=item?.status==='conectado'; return (
          <article key={String(item?.key)} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex justify-between gap-2"><h2 className="font-bold">{item?.label}</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${connected?'bg-emerald-50 text-emerald-700':'bg-slate-50 text-slate-500'}`}>{connected?'Conectado':'Não conectado'}</span></div>
            <p className="mt-1.5 text-sm text-slate-600">{item?.description}</p>
          </article>); })}
      </div>
      {!data?.canManage ? <p className="text-sm text-slate-500">Somente a conta principal ou o dono configuram chaves e webhooks.</p> : <>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <h2 className="font-bold">Chaves de API</h2>
          <p className="text-sm text-slate-600">Documentação: <code>/api/public/v1/openapi.json</code>. Envie a chave em <code>X-API-Key</code>.</p>
          <input className={inputCls} placeholder="Nome da chave" value={keyForm.name} onChange={(e)=>setKeyForm({...keyForm,name:e.target.value})} />
          <div className="flex flex-wrap gap-2">{(data.scopes??[]).map((scope:string)=><label key={scope} className="rounded-full border px-3 py-1.5 text-xs"><input type="checkbox" className="mr-1" checked={keyForm.scopes.includes(scope)} onChange={()=>setKeyForm({...keyForm,scopes:toggle(keyForm.scopes,scope)})}/>{scope}</label>)}</div>
          <button className={primaryBtn} onClick={()=>void createKey()}>Criar chave</button>
          {(data.apiKeys??[]).map((k:any)=><div key={k.id} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"><span><strong>{k.name}</strong> · {k.prefix}… · {k.scopes.join(', ')}{k.revokedAt?' · revogada':''}</span>{!k.revokedAt&&<button className={ghostBtn} onClick={()=>void apiRequest(`/integrations/api-keys/${k.id}`,{method:'DELETE'}).then(load)}>Revogar</button>}</div>)}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold">Webhooks assinados</h2><button className={ghostBtn} onClick={()=>void apiRequest('/integrations/webhooks/check-due',{method:'POST',body:'{}'}).then(load)}>Verificar preventivas vencendo</button></div>
          <input className={inputCls} placeholder="Nome" value={hookForm.name} onChange={(e)=>setHookForm({...hookForm,name:e.target.value})} />
          <input className={inputCls} placeholder="https://seu-sistema.exemplo/webhook" value={hookForm.url} onChange={(e)=>setHookForm({...hookForm,url:e.target.value})} />
          <div className="flex flex-wrap gap-2">{(data.events??[]).map((event:string)=><label key={event} className="rounded-full border px-3 py-1.5 text-xs"><input type="checkbox" className="mr-1" checked={hookForm.events.includes(event)} onChange={()=>setHookForm({...hookForm,events:toggle(hookForm.events,event)})}/>{event}</label>)}</div>
          <button className={primaryBtn} onClick={()=>void createHook()}>Criar webhook</button>
          {(data.webhooks??[]).map((w:any)=><div key={w.id} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm"><span><strong>{w.name}</strong> · {w.url} · {w.active?'ativo':'inativo'}</span><span className="flex gap-2"><button className={ghostBtn} onClick={()=>void apiRequest(`/integrations/webhooks/${w.id}/test`,{method:'POST',body:'{}'}).then(load)}>Testar</button><button className={ghostBtn} onClick={()=>void apiRequest(`/integrations/webhooks/${w.id}`,{method:'PATCH',body:JSON.stringify({active:!w.active})}).then(load)}>{w.active?'Desativar':'Ativar'}</button></span></div>)}
          <h3 className="font-semibold">Últimas entregas</h3>
          {(data.deliveries??[]).map((d:any)=><div key={d.id} className="flex flex-wrap justify-between gap-2 text-xs text-slate-600"><span>{d.event} · {d.status} · tentativas {d.attempts}{d.error?` · ${d.error}`:''}</span>{d.status!=='delivered'&&<button className={ghostBtn} onClick={()=>void apiRequest(`/integrations/webhook-deliveries/${d.id}/retry`,{method:'POST',body:'{}'}).then(load)}>Reenviar</button>}</div>)}
        </section>
      </>}
    </div>
  );
}

// ------------------------------------------------- Administração (extras)

export interface AdminExtrasViewProps {
  isOwner?: boolean;
  features?: Features;
}

type AdminTab = 'permissoes' | 'operador' | 'unidades' | 'instrumentos' | 'contratos' | 'importar' | 'auditoria';

const ADMIN_TABS: Array<{ key: AdminTab; label: string }> = [
  { key: 'permissoes', label: 'Usuários e permissões' },
  { key: 'operador', label: 'Tela dos operadores' },
  { key: 'unidades', label: 'Unidades' },
  { key: 'instrumentos', label: 'Instrumentos' },
  { key: 'contratos', label: 'Contratos e chamados' },
  { key: 'importar', label: 'Importar CSV' },
  { key: 'auditoria', label: 'Auditoria' },
];

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? 'bg-emerald-500' : 'bg-slate-300'
      }`}
    >
      <span
        className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-7' : 'left-1'}`}
      />
    </button>
  );
}

export function AdminExtrasView({ isOwner = false }: AdminExtrasViewProps) {
  const [tab, setTab] = useState<AdminTab>('permissoes');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState('');

  async function act(key: string, fn: () => Promise<unknown>, okMessage: string) {
    setBusy(key);
    setError('');
    setSuccess('');
    try {
      await fn();
      setSuccess(okMessage);
      return true;
    } catch (e) {
      setError(errMsg(e));
      return false;
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex items-center gap-1">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Settings className="h-6 w-6 text-emerald-600" /> Administração
        </h1>
        <HelpButton topic="permissoes" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Seções da administração">
        {ADMIN_TABS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setError('');
              setSuccess('');
            }}
            className={`shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              tab === key ? 'bg-emerald-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <Notice tone="red">{error}</Notice> : null}
      {success ? <Notice tone="emerald">{success}</Notice> : null}

      {tab === 'permissoes' ? <PermissionsSection act={act} busy={busy} setError={setError} /> : null}
      {tab === 'operador' ? <OperatorScreenSection act={act} busy={busy} setError={setError} /> : null}
      {tab === 'unidades' ? <UnitsSection act={act} busy={busy} setError={setError} /> : null}
      {tab === 'instrumentos' ? <InstrumentsSection act={act} busy={busy} setError={setError} /> : null}
      {tab === 'contratos' ? <ContractsSection act={act} busy={busy} setError={setError} /> : null}
      {tab === 'importar' ? <ImportSection setError={setError} /> : null}
      {tab === 'auditoria' ? <AuditSection setError={setError} /> : null}

      {isOwner ? (
        <p className="text-xs text-slate-400">
          Você está como dono: suas entradas nas empresas clientes ficam registradas na auditoria.
        </p>
      ) : null}
    </div>
  );
}

type ActFn = (key: string, fn: () => Promise<unknown>, okMessage: string) => Promise<boolean>;
interface SectionProps {
  act: ActFn;
  busy: string;
  setError: (message: string) => void;
}

function PermissionsSection({ act, busy, setError }: SectionProps) {
  const [catalog, setCatalog] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [units, setUnits] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [unitIds, setUnitIds] = useState<number[]>([]);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<any>('/admin/feature-permissions');
      setCatalog(Array.isArray(data?.catalog) ? data.catalog : []);
      setUsers(Array.isArray(data?.users) ? data.users : []);
      setUnits(Array.isArray(data?.units) ? data.units : []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    void load();
  }, [load]);

  const user = users.find((u) => String(u?.id) === selectedId);

  function pickUser(id: string) {
    setSelectedId(id);
    setPin('');
    const found = users.find((u) => String(u?.id) === id);
    setPermissions({ ...(found?.features ?? {}) });
    setUnitIds(Array.isArray(found?.unitIds) ? found.unitIds.map(Number) : []);
  }

  if (loading) return <Notice tone="slate">Carregando usuários…</Notice>;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1">
          <span className={labelCls}>Pessoa</span>
          <select value={selectedId} onChange={(e) => pickUser(e.target.value)} className={inputCls}>
            <option value="">Escolha uma pessoa…</option>
            {users.map((u) => (
              <option key={String(u?.id)} value={String(u?.id)}>
                {u?.name ?? u?.email ?? `Usuário ${u?.id}`}
                {u?.profileName ? ` — ${u.profileName}` : ''}
                {u?.active === false ? ' (inativo)' : ''}
              </option>
            ))}
          </select>
        </label>
        {user ? (
          <p className="text-sm text-slate-500">
            {user.email ?? user.username ?? ''} · perfil <strong>{user.profileName ?? user.profileSlug}</strong>
          </p>
        ) : null}
      </div>

      {!user ? (
        <Notice tone="slate">
          Escolha uma pessoa para ver e ajustar as funções dela. O ajuste vale só para ela, não para o perfil inteiro.
        </Notice>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {catalog.map((item) => {
              const key = String(item?.key);
              const base = Boolean(user.base?.[key]);
              const current = permissions[key] !== undefined ? Boolean(permissions[key]) : base;
              const adjusted = current !== base || (Array.isArray(user.adjustedKeys) && user.adjustedKeys.includes(key) && current !== base);
              const mechanicBlocked = Boolean(item?.mechanicOnly) && user.profileSlug !== 'tecnico' && user.profileSlug !== 'mecanico';
              return (
                <div
                  key={key}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
                      {item?.label ?? key}
                      {adjusted ? (
                        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">
                          Ajustado individualmente
                        </span>
                      ) : null}
                      {item?.mechanicOnly ? (
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">
                          Só mecânico
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-500">
                      Padrão do perfil: {base ? 'ligado' : 'desligado'} · agora: {current ? 'ligado' : 'desligado'}
                      {mechanicBlocked ? ' · execução continua só do mecânico' : ''}
                    </p>
                  </div>
                  <Toggle
                    label={item?.label ?? key}
                    checked={current}
                    disabled={mechanicBlocked}
                    onChange={(next) => setPermissions((p) => ({ ...p, [key]: next }))}
                  />
                </div>
              );
            })}
          </div>

          {units.length > 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Building2 className="h-5 w-5 text-emerald-600" /> Unidades que a pessoa enxerga
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {units.map((unit) => {
                  const id = Number(unit?.id);
                  const checked = unitIds.includes(id);
                  return (
                    <label
                      key={String(unit?.id)}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${
                        checked ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setUnitIds((ids) => (e.target.checked ? [...ids, id] : ids.filter((x) => x !== id)))
                        }
                        className="h-5 w-5 accent-emerald-600"
                      />
                      {unit?.name ?? `Unidade ${unit?.id}`}
                    </label>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-500">Sem nenhuma marcada, a pessoa enxerga todas as unidades.</p>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() =>
                void act(
                  'save-permissions',
                  async () => {
                    await apiRequest(`/admin/users/${user.id}/feature-permissions`, {
                      method: 'PUT',
                      body: JSON.stringify({ permissions, unitIds }),
                    });
                    await load();
                  },
                  `Permissões de ${user.name ?? 'usuário'} salvas.`,
                )
              }
              className={primaryBtn}
            >
              <Save className="h-4 w-4" /> Salvar permissões
            </button>
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() =>
                void act(
                  'reset-permissions',
                  async () => {
                    await apiRequest(`/admin/users/${user.id}/feature-permissions/reset`, { method: 'POST' });
                    await load();
                    setPermissions({ ...(user.base ?? {}) });
                  },
                  'Voltou ao padrão do perfil, só para esta pessoa.',
                )
              }
              className={ghostBtn}
            >
              <RefreshCw className="h-4 w-4" /> Voltar ao padrão
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Users className="h-5 w-5 text-emerald-600" /> PIN de acesso
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Defina um PIN novo para a pessoa entrar com o código da empresa, ou remova o PIN atual.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                inputMode="numeric"
                placeholder="Novo PIN (só números)"
                aria-label="Novo PIN"
                className={`${inputCls} w-52`}
              />
              <button
                type="button"
                disabled={busy !== '' || pin.length < 4}
                onClick={() =>
                  void act(
                    'set-pin',
                    async () => {
                      await apiRequest(`/admin/users/${user.id}/pin`, {
                        method: 'PUT',
                        body: JSON.stringify({ pin }),
                      });
                      setPin('');
                    },
                    'PIN definido. Passe o PIN para a pessoa em particular.',
                  )
                }
                className={primaryBtn}
              >
                Definir PIN
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() =>
                  void act(
                    'remove-pin',
                    () =>
                      apiRequest(`/admin/users/${user.id}/pin`, {
                        method: 'PUT',
                        body: JSON.stringify({ pin: null }),
                      }),
                    'PIN removido.',
                  )
                }
                className={ghostBtn}
              >
                Remover PIN
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function OperatorScreenSection({ act, busy, setError }: SectionProps) {
  const [blocks, setBlocks] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');
  const [weeklyGoal, setWeeklyGoal] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<any>('/company/operator-screen')
      .then((data) => {
        if (cancelled) return;
        setBlocks(data?.blocks ?? {});
        setNotice(data?.notice ?? '');
        setWeeklyGoal(data?.weeklyGoal ? String(data.weeklyGoal) : '');
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setError]);

  if (loading) return <Notice tone="slate">Carregando a configuração…</Notice>;

  return (
    <section className="space-y-4">
      <p className="flex items-center gap-1 text-sm text-slate-600">
        Escolha o que aparece na tela simples do operador. Desligar um bloco não libera função bloqueada — só esconde o
        bloco.
        <HelpButton topic="tela-operador" />
      </p>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {OPERATOR_BLOCKS.map(({ key, label }) => (
          <div key={key} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <span className="flex-1 text-sm font-semibold text-slate-800">{label}</span>
            <Toggle
              label={label}
              checked={blockEnabled(blocks, key)}
              onChange={(next) => setBlocks((b) => ({ ...b, [key]: next }))}
            />
          </div>
        ))}
      </div>
      <label className="block">
        <span className={labelCls}>Recado para os operadores</span>
        <textarea
          value={notice}
          onChange={(e) => setNotice(e.target.value)}
          rows={2}
          placeholder="Ex.: Sábado teremos parada programada na linha 2."
          className={inputCls}
        />
      </label>
      <label className="block max-w-xs">
        <span className={labelCls}>Meta da semana (serviços)</span>
        <input
          type="number"
          min="0"
          value={weeklyGoal}
          onChange={(e) => setWeeklyGoal(e.target.value)}
          placeholder="Ex.: 40"
          className={inputCls}
        />
      </label>
      <button
        type="button"
        disabled={busy !== ''}
        onClick={() =>
          void act(
            'operator-screen',
            () =>
              apiRequest('/company/operator-screen', {
                method: 'PUT',
                body: JSON.stringify({
                  blocks,
                  notice: notice.trim(),
                  weeklyGoal: weeklyGoal === '' ? 0 : Number(weeklyGoal),
                }),
              }),
            'Tela dos operadores atualizada.',
          )
        }
        className={primaryBtn}
      >
        <Save className="h-4 w-4" /> Salvar tela dos operadores
      </button>
    </section>
  );
}

/** CRUD simples e reutilizável (unidades, instrumentos, contratos). */
function SimpleCrud({
  title,
  endpoint,
  fields,
  act,
  busy,
  setError,
  renderExtra,
}: SectionProps & {
  title: string;
  endpoint: string;
  fields: Array<{ key: string; label: string; type?: string; placeholder?: string }>;
  renderExtra?: (item: any, reload: () => Promise<void>) => React.ReactNode;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<any>(endpoint);
      const list = Array.isArray(data) ? data : (data?.items ?? data?.units ?? data?.instruments ?? data?.contracts ?? []);
      setItems(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [endpoint, setError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      const value = (form[field.key] ?? '').trim();
      if (!value) continue;
      payload[field.key] = field.type === 'number' ? Number(value) : value;
    }
    const ok = await act(
      `crud-${endpoint}`,
      async () => {
        if (editingId !== null) {
          await apiRequest(`${endpoint}/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
          await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(payload) });
        }
        await load();
      },
      editingId !== null ? 'Alterações salvas.' : 'Cadastro criado.',
    );
    if (ok) {
      setForm({});
      setEditingId(null);
    }
  }

  if (loading) return <Notice tone="slate">Carregando…</Notice>;

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-base font-bold text-slate-900">{editingId !== null ? `Editar — ${title}` : `Novo — ${title}`}</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <label key={field.key}>
              <span className={labelCls}>{field.label}</span>
              <input
                type={field.type ?? 'text'}
                value={form[field.key] ?? ''}
                placeholder={field.placeholder}
                onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                className={inputCls}
              />
            </label>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy !== ''} onClick={() => void save()} className={primaryBtn}>
            {editingId !== null ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {editingId !== null ? 'Salvar alterações' : 'Cadastrar'}
          </button>
          {editingId !== null ? (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm({});
              }}
              className={ghostBtn}
            >
              Cancelar edição
            </button>
          ) : null}
        </div>
      </div>

      {items.length === 0 ? (
        <Notice tone="slate">Nenhum cadastro ainda.</Notice>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={String(item?.id)} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {[item?.code, item?.name ?? item?.providerName ?? item?.title].filter(Boolean).join(' · ') ||
                      `Registro ${item?.id}`}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {fields
                      .slice(1)
                      .map((field) =>
                        item?.[field.key]
                          ? `${field.label}: ${field.type === 'date' ? fmtDate(item[field.key]) : item[field.key]}`
                          : null,
                      )
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {item?.calibrationDueAt &&
                  String(item.calibrationDueAt).slice(0, 10) < dateKey(new Date()) ? (
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-bold text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> Calibração vencida em {fmtDate(item.calibrationDueAt)}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className={ghostBtn}
                    onClick={() => {
                      setEditingId(Number(item.id));
                      const next: Record<string, string> = {};
                      for (const field of fields) {
                        next[field.key] = item?.[field.key] ? String(item[field.key]).slice(0, field.type === 'date' ? 10 : undefined) : '';
                      }
                      setForm(next);
                    }}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    disabled={busy !== ''}
                    aria-label="Excluir"
                    className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-white px-3 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                    onClick={() =>
                      void act(
                        `delete-${endpoint}-${item.id}`,
                        async () => {
                          await apiRequest(`${endpoint}/${item.id}`, { method: 'DELETE' });
                          await load();
                        },
                        'Cadastro excluído.',
                      )
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {renderExtra ? <div className="mt-3 border-t border-slate-100 pt-3">{renderExtra(item, load)}</div> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UnitsSection(props: SectionProps) {
  return (
    <SimpleCrud
      {...props}
      title="unidade"
      endpoint="/company/units"
      fields={[
        { key: 'name', label: 'Nome da unidade', placeholder: 'Ex.: Planta 1' },
        { key: 'code', label: 'Código', placeholder: 'Ex.: PL1' },
        { key: 'city', label: 'Cidade' },
        { key: 'address', label: 'Endereço' },
      ]}
    />
  );
}

function InstrumentsSection(props: SectionProps) {
  return (
    <SimpleCrud
      {...props}
      title="instrumento"
      endpoint="/instruments"
      fields={[
        { key: 'name', label: 'Nome do instrumento', placeholder: 'Ex.: Multímetro' },
        { key: 'code', label: 'Código', placeholder: 'Ex.: INST-01' },
        { key: 'calibrationDueAt', label: 'Calibração válida até', type: 'date' },
        { key: 'serialNumber', label: 'Número de série' },
      ]}
    />
  );
}

function ContractsSection(props: SectionProps) {
  const { act, busy } = props;
  const [callTitle, setCallTitle] = useState<Record<string, string>>({});

  return (
    <SimpleCrud
      {...props}
      title="contrato de serviço (SLA)"
      endpoint="/service-contracts"
      fields={[
        { key: 'name', label: 'Nome do contrato', placeholder: 'Ex.: Manutenção dos compressores' },
        { key: 'providerName', label: 'Empresa prestadora' },
        { key: 'slaHours', label: 'SLA de atendimento (horas)', type: 'number', placeholder: 'Ex.: 8' },
        { key: 'endsAt', label: 'Vigência até', type: 'date' },
      ]}
      renderExtra={(contract, reload) => {
        const calls: any[] = Array.isArray(contract?.calls) ? contract.calls : [];
        return (
          <div className="space-y-2">
            <p className="text-sm font-bold text-slate-800">Chamados externos</p>
            {calls.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum chamado aberto neste contrato.</p>
            ) : (
              <ul className="space-y-2">
                {calls.map((call) => (
                  <li key={String(call?.id)} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                      {call?.title ?? call?.description ?? `Chamado ${call?.id}`}
                      <span className="ml-2 text-xs font-semibold text-slate-400">{statusLabel(call?.status)}</span>
                    </span>
                    <select
                      value={String(call?.status ?? 'aberta')}
                      aria-label="Status do chamado"
                      className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
                      onChange={(e) =>
                        void act(
                          `call-status-${call.id}`,
                          async () => {
                            await apiRequest(`/external-calls/${call.id}/status`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: e.target.value }),
                            });
                            await reload();
                          },
                          'Status do chamado atualizado.',
                        )
                      }
                    >
                      <option value="aberta">Aberto</option>
                      <option value="em_atendimento">Em atendimento</option>
                      <option value="aguardando_terceiro">Aguardando terceiro</option>
                      <option value="concluida">Concluído</option>
                      <option value="cancelada">Cancelado</option>
                    </select>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={callTitle[String(contract?.id)] ?? ''}
                onChange={(e) => setCallTitle((c) => ({ ...c, [String(contract?.id)]: e.target.value }))}
                placeholder="Descreva o chamado para a prestadora"
                aria-label="Novo chamado externo"
                className={`${inputCls} flex-1`}
              />
              <button
                type="button"
                disabled={busy !== '' || !(callTitle[String(contract?.id)] ?? '').trim()}
                onClick={() =>
                  void act(
                    `call-new-${contract.id}`,
                    async () => {
                      await apiRequest(`/service-contracts/${contract.id}/calls`, {
                        method: 'POST',
                        body: JSON.stringify({ title: (callTitle[String(contract.id)] ?? '').trim() }),
                      });
                      setCallTitle((c) => ({ ...c, [String(contract.id)]: '' }));
                      await reload();
                    },
                    'Chamado aberto para a prestadora.',
                  )
                }
                className={primaryBtn}
              >
                Abrir chamado
              </button>
            </div>
          </div>
        );
      }}
    />
  );
}

function ImportSection({ setError }: { setError: (message: string) => void }) {
  const [entity, setEntity] = useState('assets');
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function runPreview(content: string) {
    if (!content.trim()) {
      setError('Cole o conteúdo do CSV ou escolha o arquivo primeiro.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest<any>('/admin/import/preview', {
        method: 'POST',
        body: JSON.stringify({ entity, csvContent: content }),
      });
      setPreview(data);
    } catch (e) {
      setError(errMsg(e));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  const rows: any[] = Array.isArray(preview?.rows)
    ? preview.rows
    : Array.isArray(preview?.preview)
      ? preview.preview
      : [];
  const errors: any[] = Array.isArray(preview?.errors) ? preview.errors : [];

  return (
    <section className="space-y-4">
      <p className="text-sm text-slate-600">
        Importe equipamentos de uma planilha CSV. Primeiro você vê a prévia — nada é gravado nesta etapa.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label>
          <span className={labelCls}>O que importar</span>
          <select value={entity} onChange={(e) => setEntity(e.target.value)} className={inputCls}>
            <option value="assets">Equipamentos</option>
            <option value="parts">Peças</option>
            <option value="preventives">Preventivas</option>
          </select>
        </label>
        <label>
          <span className={labelCls}>Arquivo CSV</span>
          <span className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            <Upload className="h-5 w-5 text-emerald-600" /> Escolher arquivo
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((text) => {
                  setCsv(text);
                  void runPreview(text);
                });
                e.target.value = '';
              }}
            />
          </span>
        </label>
      </div>
      <label className="block">
        <span className={labelCls}>Ou cole o conteúdo do CSV</span>
        <textarea
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          rows={6}
          placeholder={'tag;nome;setor\nCOMP-01;Compressor 1;Utilidades'}
          className={`${inputCls} font-mono text-xs`}
        />
      </label>
      <button type="button" disabled={busy} onClick={() => void runPreview(csv)} className={primaryBtn}>
        <Search className="h-4 w-4" /> {busy ? 'Conferindo…' : 'Ver prévia'}
      </button>

      {preview ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-base font-bold text-slate-900">
            Prévia: {rows.length} linha(s)
            {preview?.total !== undefined ? ` de ${preview.total}` : ''}
            {errors.length > 0 ? <span className="text-red-700"> · {errors.length} problema(s)</span> : null}
          </h2>
          {errors.length > 0 ? (
            <ul className="space-y-1 text-sm font-medium text-red-700">
              {errors.slice(0, 10).map((err, i) => (
                <li key={i}>{typeof err === 'string' ? err : (err?.message ?? JSON.stringify(err))}</li>
              ))}
            </ul>
          ) : null}
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                    {Object.keys(rows[0] ?? {}).map((key) => (
                      <th key={key} className="px-2 py-2 font-bold">
                        {key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map((row, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      {Object.keys(rows[0] ?? {}).map((key) => (
                        <td key={key} className="max-w-48 truncate px-2 py-2 text-slate-700">
                          {String(row?.[key] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="text-xs text-slate-500">
            Prévia conferida. A gravação definitiva é feita pelo administrador após revisar as linhas acima.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function AuditSection({ setError }: { setError: (message: string) => void }) {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<any>('/admin/audit')
      .then((data) => {
        if (!cancelled) setLogs(Array.isArray(data?.auditLogs) ? data.auditLogs : Array.isArray(data) ? data : []);
      })
      .catch((e) => {
        if (!cancelled) setError(errMsg(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setError]);

  if (loading) return <Notice tone="slate">Carregando a auditoria…</Notice>;
  if (logs.length === 0) return <Notice tone="slate">Nenhum registro de auditoria ainda.</Notice>;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <ul className="divide-y divide-slate-100">
        {logs.map((log, i) => (
          <li key={String(log?.id ?? i)} className="flex items-start gap-3 px-4 py-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">
                {log?.summary ?? log?.action ?? 'Registro'}
                {log?.viaOwnerAccess ? (
                  <span className="ml-2 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">
                    Acesso do dono
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-slate-500">
                {[log?.userName, log?.entity, fmtDateTime(log?.createdAt)].filter(Boolean).join(' · ')}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
