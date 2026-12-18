import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Award,
  Bell,
  Building2,
  CalendarClock,
  Check,
  CheckCheck,
  ClipboardPlus,
  ClockAlert,
  CreditCard,
  Layers,
  PackageMinus,
  Search,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  CLIENT_NOTIFICATION_TYPES,
  formatDateBR,
  formatDateTimeBR,
  NOTIFICATION_TYPE_META,
  type CompanySettings,
  type NotificationItem,
  type NotificationType,
  type UserNotificationPreferences,
} from '../types.ts';

export function getNotificationIcon(type: NotificationType, className = 'h-4 w-4') {
  switch (type) {
    case 'os_emergencial':
    case 'empresa_inadimplente':
      return <AlertOctagon className={`${className} text-red-600`} />;
    case 'preventiva_atrasada':
    case 'teste_acabando':
      return <ClockAlert className={`${className} text-amber-600`} />;
    case 'preventivas_agrupaveis':
      return <Layers className={`${className} text-indigo-600`} />;
    case 'planejada_proxima':
    case 'fatura_vencendo':
      return <CalendarClock className={`${className} text-blue-600`} />;
    case 'os_atribuida':
      return <Wrench className={`${className} text-sky-600`} />;
    case 'nova_solicitacao':
      return <ClipboardPlus className={`${className} text-emerald-600`} />;
    case 'nova_empresa':
      return <Building2 className={`${className} text-indigo-600`} />;
    case 'estoque_minimo':
      return <PackageMinus className={`${className} text-orange-600`} />;
    case 'calibracao_vencendo':
      return <Award className={`${className} text-purple-600`} />;
    case 'assinatura_vencendo':
      return <CreditCard className={`${className} text-rose-600`} />;
    default:
      return <Bell className={`${className} text-slate-600`} />;
  }
}

interface NotificationsViewProps {
  onOpenNotification: (n: NotificationItem) => Promise<void> | void;
  onMarkAllRead: () => Promise<void>;
  onMergeDecision: (notifId: number, decision: 'juntas' | 'separadas') => Promise<void>;
  refreshKey: number;
}

const ALL_TYPES: NotificationType[] = CLIENT_NOTIFICATION_TYPES;

export function NotificationsView({
  onOpenNotification,
  onMarkAllRead,
  onMergeDecision,
  refreshKey,
}: NotificationsViewProps) {
  const [tab, setTab] = useState<'historico' | 'preferencias' | 'empresa'>('historico');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [periodFilter, setPeriodFilter] = useState<string>('90d');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const [preferences, setPreferences] = useState<UserNotificationPreferences | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [canEditCompany, setCanEditCompany] = useState(false);

  const [leadDaysInput, setLeadDaysInput] = useState('7, 1, 0');
  const [mergeWindowInput, setMergeWindowInput] = useState(5);
  const [retentionInput, setRetentionInput] = useState(90);

  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function loadNotifications() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (typeFilter) params.set('type', typeFilter);
      if (periodFilter) params.set('period', periodFilter);
      if (search.trim()) params.set('search', search.trim());
      if (onlyUnread) params.set('onlyUnread', 'true');

      const res = await apiRequest<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>(`/notifications?${params.toString()}`);
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao carregar notificações.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function loadSettings() {
    try {
      const [prefRes, compRes] = await Promise.all([
        apiRequest<{ preferences: UserNotificationPreferences; isSuperAdmin: boolean }>(
          '/notifications/preferences',
        ),
        apiRequest<{ company: CompanySettings; canEdit: boolean }>('/company/settings'),
      ]);
      setPreferences(prefRes.preferences);
      setIsSuperAdmin(prefRes.isSuperAdmin);
      setCompany(compRes.company);
      setCanEditCompany(compRes.canEdit);
      setLeadDaysInput(compRes.company.plannedAlertDays.join(', '));
      setMergeWindowInput(compRes.company.preventiveMergeWindowDays);
      setRetentionInput(compRes.company.retentionDays);
    } catch {
      // ignora erro secundário ao abrir histórico
    }
  }

  useEffect(() => {
    loadNotifications();
  }, [typeFilter, periodFilter, onlyUnread, refreshKey]);

  useEffect(() => {
    loadSettings();
  }, [refreshKey]);

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    await loadNotifications();
  }

  async function handleMergeClick(id: number, decision: 'juntas' | 'separadas') {
    setBusyId(id);
    setFeedback(null);
    try {
      await onMergeDecision(id, decision);
      setFeedback({
        type: 'ok',
        text:
          decision === 'juntas'
            ? 'Preventivas agrupadas com sucesso e Ordem de Serviço unificada gerada.'
            : 'As preventivas foram mantidas em execuções separadas.',
      });
      await loadNotifications();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível registrar decisão.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePreferences() {
    if (!preferences) return;
    setFeedback(null);
    try {
      await apiRequest('/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify(preferences),
      });
      setFeedback({ type: 'ok', text: 'Preferências individuais de notificação salvas.' });
      await loadNotifications();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar preferências.',
      });
    }
  }

  async function handleSaveCompanySettings(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const parsedDays = leadDaysInput
      .split(/[,\s;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 90);

    if (parsedDays.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Informe ao menos um número de dias válido (ex: 7, 1, 0).',
      });
      return;
    }

    try {
      const res = await apiRequest<{
        company: CompanySettings;
        generatedNotificationsCount: number;
      }>('/company/settings', {
        method: 'PUT',
        body: JSON.stringify({
          plannedAlertDays: parsedDays,
          preventiveMergeWindowDays: Number(mergeWindowInput),
          retentionDays: Number(retentionInput),
        }),
      });
      setCompany(res.company);
      setLeadDaysInput(res.company.plannedAlertDays.join(', '));
      setMergeWindowInput(res.company.preventiveMergeWindowDays);
      setRetentionInput(res.company.retentionDays);
      setFeedback({
        type: 'ok',
        text: `Configurações da empresa atualizadas.${
          res.generatedNotificationsCount > 0
            ? ` ${res.generatedNotificationsCount} nova(s) notificação(ões) gerada(s).`
            : ''
        }`,
      });
      await loadNotifications();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configurações da empresa.',
      });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setTab('historico')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'historico' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Bell className="h-3.5 w-3.5" /> Histórico ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('preferencias')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'preferencias' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> Minhas Preferências
          </button>
          {canEditCompany && (
            <button
              type="button"
              onClick={() => setTab('empresa')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'empresa' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" /> Configurações da Empresa
            </button>
          )}
        </div>

        {tab === 'historico' && unreadCount > 0 && (
          <button
            type="button"
            onClick={async () => {
              await onMarkAllRead();
              await loadNotifications();
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <CheckCheck className="h-4 w-4 text-blue-600" /> Marcar todas como lidas
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-3 py-2 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {tab === 'historico' && (
        <div className="space-y-4">
          {/* Barra de Busca e Filtros */}
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-3"
          >
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por equipamento, TAG, código OS ou descrição..."
                aria-label="Buscar notificações"
                className="w-full rounded-md border border-slate-300 pl-8 pr-3 py-1.5 text-xs text-slate-900"
              />
            </div>

            <select
              aria-label="Filtrar notificações por período"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="90d">Últimos 90 dias (histórico completo)</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="7d">Últimos 7 dias</option>
              <option value="hoje">Hoje (24h)</option>
            </select>

            <select
              aria-label="Filtrar notificações por tipo"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Todos os tipos</option>
              {ALL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {NOTIFICATION_TYPE_META[t].label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap px-1">
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Não lidas ({unreadCount})
            </label>

            <button
              type="submit"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              Buscar
            </button>
          </form>

          {/* Lista de Notificações */}
          <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
            {loading ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Carregando histórico de notificações...
              </p>
            ) : items.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Nenhuma notificação encontrada para os filtros selecionados.
              </p>
            ) : (
              items.map((n) => {
                const isEmergency = n.type === 'os_emergencial';
                const meta = NOTIFICATION_TYPE_META[n.type];
                const isPendingMerge =
                  n.type === 'preventivas_agrupaveis' &&
                  n.mergeData?.decision === 'pendente';

                return (
                  <div
                    key={n.id}
                    className={`p-4 transition-colors ${
                      isEmergency
                        ? n.read
                          ? 'bg-red-50/40'
                          : 'bg-red-50/90'
                        : n.read
                          ? 'bg-white'
                          : 'bg-blue-50/40'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenNotification(n)}
                        className="flex items-start gap-3 text-left flex-1 min-w-0 group"
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                            isEmergency
                              ? 'border-red-300 bg-red-100'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          {getNotificationIcon(n.type, 'h-4 w-4')}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {!n.read && (
                              <span
                                aria-label="Não lida"
                                className={`h-2 w-2 rounded-full shrink-0 ${
                                  isEmergency ? 'bg-red-600' : 'bg-blue-600'
                                }`}
                              />
                            )}
                            <span
                              className={`text-sm font-semibold group-hover:underline ${
                                isEmergency ? 'text-red-800' : 'text-slate-900'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                              {meta?.label || n.type}
                            </span>
                            {n.assetTag && (
                              <span className="font-mono text-[11px] font-semibold text-slate-700">
                                {n.assetTag}
                                {n.assetName ? ` · ${n.assetName}` : ''}
                              </span>
                            )}
                          </div>

                          <p
                            className={`mt-1 text-xs leading-relaxed ${
                              isEmergency ? 'text-red-900 font-medium' : 'text-slate-600'
                            }`}
                          >
                            {n.message}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">
                              {formatDateTimeBR(n.createdAt)}
                            </span>
                            <span>{n.read ? 'Lida' : 'Não lida'}</span>
                            {n.mergeData?.decision === 'juntas' && n.mergeData.combinedWorkOrderCode && (
                              <span className="font-semibold text-emerald-700">
                                Agrupada em {n.mergeData.combinedWorkOrderCode}
                              </span>
                            )}
                            {n.mergeData?.decision === 'separadas' && (
                              <span className="font-medium text-slate-600">
                                Mantidas separadas
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {isPendingMerge && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pl-3">
                          <button
                            type="button"
                            disabled={busyId === n.id}
                            onClick={() => handleMergeClick(n.id, 'juntas')}
                            className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" /> Juntar e executar juntas
                          </button>
                          <button
                            type="button"
                            disabled={busyId === n.id}
                            onClick={() => handleMergeClick(n.id, 'separadas')}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            Manter separadas
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'preferencias' && preferences && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Preferências Individuais de Notificação
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Escolha quais tipos de aviso automático deseja receber no painel dentro do ManutPro ERP.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSavePreferences}
              className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Salvar Preferências
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {ALL_TYPES.map((typeKey) => {
              const meta = NOTIFICATION_TYPE_META[typeKey];
              const isSub = typeKey === 'assinatura_vencendo';
              const disabled = isSub && !isSuperAdmin;
              return (
                <label
                  key={typeKey}
                  className={`flex items-center justify-between gap-4 py-3 ${
                    disabled ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-md border border-slate-200 bg-slate-50 p-1.5">
                      {getNotificationIcon(typeKey, 'h-4 w-4')}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-900">{meta.label}</p>
                      <p className="text-xs text-slate-500">{meta.description}</p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={Boolean(preferences[typeKey])}
                    onChange={(e) =>
                      setPreferences({
                        ...preferences,
                        [typeKey]: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'empresa' && company && canEditCompany && (
        <form
          onSubmit={handleSaveCompanySettings}
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-5 max-w-2xl"
        >
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Regras de Notificação · {company.name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              CNPJ {company.cnpj} · Plano {company.planName} (vence em{' '}
              {formatDateBR(company.subscriptionExpiresAt)})
            </p>
          </div>

          <div>
            <label
              htmlFor="comp-lead-days"
              className="block text-xs font-semibold text-slate-700"
            >
              Antecedência para Manutenções Planejadas (dias antes, separados por vírgula)
            </label>
            <input
              id="comp-lead-days"
              type="text"
              required
              value={leadDaysInput}
              onChange={(e) => setLeadDaysInput(e.target.value)}
              placeholder="7, 1, 0"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Exemplo: <span className="font-mono">7, 1, 0</span> envia avisos 7 dias antes, 1 dia antes e no dia da execução.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="comp-merge-window"
                className="block text-xs font-semibold text-slate-700"
              >
                Janela para sugerir juntar preventivas (dias)
              </label>
              <input
                id="comp-merge-window"
                type="number"
                min={1}
                max={60}
                required
                value={mergeWindowInput}
                onChange={(e) => setMergeWindowInput(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Preventivas do mesmo equipamento dentro desta distância recebem sugestão de agrupamento.
              </p>
            </div>

            <div>
              <label
                htmlFor="comp-retention"
                className="block text-xs font-semibold text-slate-700"
              >
                Retenção mínima do histórico (dias)
              </label>
              <input
                id="comp-retention"
                type="number"
                min={90}
                max={730}
                required
                value={retentionInput}
                onChange={(e) => setRetentionInput(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                O histórico de notificações é mantido por no mínimo 90 dias.
              </p>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-200 pt-4">
            <button
              type="submit"
              className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Salvar Configurações da Empresa
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
