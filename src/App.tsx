import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  CalendarCheck2,
  Check,
  CheckCheck,
  ClipboardList,
  Cpu,
  Crown,
  Factory,
  LayoutDashboard,
  LogOut,
  Menu,
  Rocket,
  Settings,
  ShoppingBag,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  apiRequest,
  setAuthToken,
  setBlockedHandler,
  setSelectedCompanyId,
  setSimulatedProfile,
  setUnauthorizedHandler,
  type BlockedAccountInfo,
} from './frontend/api.ts';
import { LandingPage } from './frontend/components/LandingPage.tsx';
import { LoginView, type DemoAccountItem } from './frontend/components/LoginView.tsx';
import { AdminView } from './frontend/modules/AdminView.tsx';
import { AssetsView } from './frontend/modules/AssetsView.tsx';
import { DashboardView } from './frontend/modules/DashboardView.tsx';
import { InventoryView } from './frontend/modules/InventoryView.tsx';
import { getNotificationIcon, NotificationsView } from './frontend/modules/NotificationsView.tsx';
import { OnboardingWizard } from './frontend/modules/OnboardingWizard.tsx';
import { OwnerConsole } from './frontend/modules/OwnerConsole.tsx';
import { PreventivesView } from './frontend/modules/PreventivesView.tsx';
import { PurchasesView } from './frontend/modules/PurchasesView.tsx';
import { ReliabilityView } from './frontend/modules/ReliabilityView.tsx';
import { RequestsView } from './frontend/modules/RequestsView.tsx';
import { TeamView } from './frontend/modules/TeamView.tsx';
import { TpmView } from './frontend/modules/TpmView.tsx';
import { WorkOrdersView } from './frontend/modules/WorkOrdersView.tsx';
import {
  CLIENT_NOTIFICATION_TYPES,
  formatDateTimeBR,
  NOTIFICATION_TYPE_META,
  type AuthUser,
  type CompanySettings,
  type ModuleKey,
  type NotificationItem,
  type Profile,
  type ProfileSlug,
} from './frontend/types.ts';

const NAV_ITEMS: Array<{
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'ativos', label: 'Ativos / Equipamentos', icon: Cpu },
  { key: 'solicitacoes', label: 'Solicitações', icon: ClipboardList },
  { key: 'ordens_servico', label: 'Ordens de Serviço', icon: Wrench },
  { key: 'preventivas', label: 'Planejadas', icon: CalendarCheck2 },
  { key: 'estoque', label: 'Estoque / Almox.', icon: Boxes },
  { key: 'compras', label: 'Compras', icon: ShoppingBag },
  { key: 'equipe', label: 'Equipe Técnica', icon: Users },
  { key: 'indicadores', label: 'Indicadores', icon: BarChart3 },
  { key: 'tpm', label: 'TPM / Melhoria', icon: Sparkles },
  { key: 'notificacoes', label: 'Notificações', icon: Bell },
  { key: 'administracao', label: 'Administração', icon: Settings },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    needsAdminSetup: boolean;
    adminEmail: string;
    demoAccounts: DemoAccountItem[];
    demoMode: boolean;
  }>({ loaded: false, needsAdminSetup: false, adminEmail: '', demoAccounts: [], demoMode: false });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [impersonatedCompany, setImpersonatedCompany] = useState<CompanySettings | null>(null);
  const [blockedInfo, setBlockedInfo] = useState<BlockedAccountInfo | null>(null);

  const [realProfile, setRealProfile] = useState<Profile | null>(null);
  const [effectiveProfile, setEffectiveProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifTypeFilter, setNotifTypeFilter] = useState<string>('');
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  const [dismissedToastIds, setDismissedToastIds] = useState<number[]>([]);
  const [mergeBusyId, setMergeBusyId] = useState<number | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [tenantRefreshKey, setTenantRefreshKey] = useState(0);
  const [setupToken, setSetupToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('setupToken') || '';
  });

  // Visitante sem login vê a página comercial; "Entrar" leva ao login.
  // Link de ativação (setupToken) e conta bloqueada vão direto ao fluxo próprio.
  const [publicView, setPublicView] = useState<'landing' | 'login'>(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('setupToken')
      ? 'login'
      : 'landing',
  );

  const bellContainerRef = useRef<HTMLDivElement | null>(null);

  const refreshStatus = useCallback(async () => {
    const status = await apiRequest<{
      needsAdminSetup: boolean;
      adminEmail: string;
      demoAccounts: DemoAccountItem[];
      demoMode: boolean;
    }>('/auth/status');
    setAuthStatus({ loaded: true, ...status });
  }, []);

  const clearSessionState = useCallback(() => {
    setAuthToken(null);
    setSimulatedProfile(null);
    setSelectedCompanyId(null);
    setUser(null);
    setCompany(null);
    setImpersonatedCompany(null);
    setRealProfile(null);
    setEffectiveProfile(null);
    setNotifications([]);
    setUnreadCount(0);
    setDismissedToastIds([]);
  }, []);

  useEffect(() => {
    refreshStatus().catch(() => {
      setAuthStatus((s) => ({ ...s, loaded: true }));
    });
    setUnauthorizedHandler(() => {
      clearSessionState();
    });
    setBlockedHandler((info) => {
      clearSessionState();
      setBlockedInfo(info);
      setPublicView('login');
    });
    return () => {
      setUnauthorizedHandler(null);
      setBlockedHandler(null);
    };
  }, [refreshStatus, clearSessionState]);

  function clearSetupToken() {
    setSetupToken('');
    if (typeof window !== 'undefined' && window.location.search.includes('setupToken')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('setupToken');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  }

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (bellContainerRef.current && !bellContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [notifOpen]);

  const inClientErp = Boolean(user && (!user.isSuperAdmin || impersonatedCompany));

  const refreshNotifications = useCallback(async () => {
    if (!inClientErp) return;
    try {
      const res = await apiRequest<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>('/notifications');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
      setNotifRefreshKey((k) => k + 1);
    } catch {
      // ignora erro temporário de polling
    }
  }, [inClientErp]);

  useEffect(() => {
    if (!inClientErp) return;
    const timer = window.setInterval(() => {
      refreshNotifications();
    }, 30000);

    const onChanged = () => {
      refreshNotifications();
    };
    window.addEventListener('manutpro:notifications-changed', onChanged);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('manutpro:notifications-changed', onChanged);
    };
  }, [inClientErp, refreshNotifications]);

  async function loadMe() {
    const me = await apiRequest<{
      user: AuthUser;
      company: CompanySettings | null;
      profile: Profile;
      effectiveProfile: Profile;
      profiles: Profile[];
      notifications: NotificationItem[];
      unreadCount: number;
    }>('/auth/me');
    setUser(me.user);
    setCompany(me.company);
    setRealProfile(me.profile);
    setEffectiveProfile(me.effectiveProfile);
    setProfiles(me.profiles.filter((p) => p.slug !== 'super_admin'));
    setNotifications(me.notifications);
    setUnreadCount(me.unreadCount);
    setNotifRefreshKey((k) => k + 1);

    const allowedByPlan = (mod: ModuleKey) => {
      if (me.user.isSuperAdmin || mod === 'notificacoes') return true;
      if (!me.company?.enabledModules?.length) return true;
      return me.company.enabledModules.includes(mod);
    };
    const firstAllowed = NAV_ITEMS.find(
      (n) => me.effectiveProfile.permissions[n.key]?.view && allowedByPlan(n.key),
    );
    const canViewActive =
      me.effectiveProfile.permissions[activeModule]?.view && allowedByPlan(activeModule);
    if (firstAllowed && !canViewActive) {
      setActiveModule(firstAllowed.key);
    }
  }

  function handleAuthSuccess(payload: {
    token: string;
    user: AuthUser;
    company?: CompanySettings | null;
    profile: Profile;
    effectiveProfile: Profile;
    profiles: Profile[];
  }) {
    setBlockedInfo(null);
    setAuthToken(payload.token);
    setSimulatedProfile(null);
    setImpersonatedCompany(null);
    setUser(payload.user);
    setRealProfile(payload.profile);
    setEffectiveProfile(payload.effectiveProfile);
    setProfiles(payload.profiles.filter((p) => p.slug !== 'super_admin'));
    setDismissedToastIds([]);

    if (payload.user.isSuperAdmin) {
      // Ambiente 1: Dono cai direto no Painel do Dono
      setSelectedCompanyId(null);
      setCompany(null);
    } else {
      // Ambiente 2: Cliente cai direto no ERP isolado da própria empresa
      setSelectedCompanyId(null);
      setCompany(payload.company || null);
      const firstAllowed = NAV_ITEMS.find((n) => payload.effectiveProfile.permissions[n.key]?.view);
      setActiveModule(firstAllowed ? firstAllowed.key : 'solicitacoes');
      loadMe().catch(() => {});
    }
  }

  async function handleOwnerEnterCompany(targetCompany: CompanySettings) {
    setSelectedCompanyId(targetCompany.id);
    setSimulatedProfile(null);
    setImpersonatedCompany(targetCompany);
    setCompany(targetCompany);
    setActiveModule('dashboard');
    setTenantRefreshKey((k) => k + 1);
    setDismissedToastIds([]);
    await loadMe();
  }

  async function handleOwnerExitCompany() {
    const prevId = impersonatedCompany?.id;
    try {
      await apiRequest('/owner/exit-company', {
        method: 'POST',
        body: JSON.stringify({ companyId: prevId }),
      });
    } catch {
      // prossegue retorno mesmo em caso de erro de rede
    }
    setSimulatedProfile(null);
    setSelectedCompanyId(null);
    setImpersonatedCompany(null);
    setCompany(null);
    setNotifications([]);
    setUnreadCount(0);
    setDismissedToastIds([]);
  }

  async function handleSimulateProfile(slug: ProfileSlug) {
    setSimulatedProfile(slug === realProfile?.slug ? null : slug);
    setDismissedToastIds([]);
    await loadMe();
  }

  async function handleMarkNotificationsRead() {
    await apiRequest('/notifications/read-all', { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    setNotifRefreshKey((k) => k + 1);
  }

  async function handleOpenNotification(n: NotificationItem) {
    if (!n.read) {
      try {
        await apiRequest(`/notifications/${n.id}/read`, { method: 'PATCH' });
        setNotifications((prev) =>
          prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
        setNotifRefreshKey((k) => k + 1);
      } catch {
        // segue navegação
      }
    }
    const mod = n.moduleLink as ModuleKey;
    if (NAV_ITEMS.some((i) => i.key === mod) && effectiveProfile?.permissions[mod]?.view) {
      setActiveModule(mod);
    } else if (effectiveProfile?.permissions.notificacoes?.view) {
      setActiveModule('notificacoes');
    }
    setNotifOpen(false);
  }

  async function handleMergeDecision(notifId: number, decision: 'juntas' | 'separadas') {
    setMergeBusyId(notifId);
    try {
      await apiRequest(`/notifications/${notifId}/merge-decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await refreshNotifications();
    } finally {
      setMergeBusyId(null);
    }
  }

  function handleLogout() {
    clearSessionState();
    setBlockedInfo(null);
    setPublicView('landing');
    refreshStatus().catch(() => {});
  }

  if (!authStatus.loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-sm text-slate-600">
        Carregando ManutPro ERP...
      </div>
    );
  }

  if (!user || !effectiveProfile) {
    if (publicView === 'landing' && !setupToken && !blockedInfo) {
      return <LandingPage onLogin={() => setPublicView('login')} />;
    }
    return (
      <LoginView
        needsAdminSetup={authStatus.needsAdminSetup}
        adminEmail={authStatus.adminEmail}
        demoAccounts={authStatus.demoAccounts}
        demoMode={authStatus.demoMode}
        setupToken={setupToken}
        externalBlockedInfo={blockedInfo}
        onClearExternalBlocked={() => setBlockedInfo(null)}
        onClearSetupToken={clearSetupToken}
        onBackToHome={() => setPublicView('landing')}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  // AMBIENTE 1 — PAINEL DO DONO DO PROGRAMA
  if (user.isSuperAdmin && !impersonatedCompany) {
    return (
      <OwnerConsole
        user={user}
        onEnterCompany={handleOwnerEnterCompany}
        onLogout={handleLogout}
      />
    );
  }

  // AMBIENTE 2 — ERP DA EMPRESA CLIENTE (isolado por companyId)
  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!effectiveProfile.permissions[item.key]?.view) return false;
    if (!user.isSuperAdmin && company?.enabledModules?.length) {
      if (item.key !== 'notificacoes' && !company.enabledModules.includes(item.key)) {
        return false;
      }
    }
    return true;
  });
  const currentNav = NAV_ITEMS.find((n) => n.key === activeModule) || visibleNav[0];
  const currentPermission = effectiveProfile.permissions[activeModule] || {
    view: false,
    create: false,
    edit: false,
    delete: false,
  };

  const popoverNotifications = notifications.filter((n) =>
    notifTypeFilter ? n.type === notifTypeFilter : true,
  );

  // Toast destacado de OS Emergencial para Gestor e Supervisor
  const emergencyToast =
    effectiveProfile.slug === 'gestor' || effectiveProfile.slug === 'supervisor'
      ? notifications.find(
          (n) =>
            n.type === 'os_emergencial' && !n.read && !dismissedToastIds.includes(n.id),
        ) || null
      : null;

  function renderActiveModule() {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView key={`dash-${tenantRefreshKey}`} onNavigate={setActiveModule} />;
      case 'ativos':
        return <AssetsView key={`assets-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'solicitacoes':
        return <RequestsView key={`req-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'ordens_servico':
        return <WorkOrdersView key={`wo-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'preventivas':
        return <PreventivesView key={`prev-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'estoque':
        return (
          <InventoryView
            key={`inv-${tenantRefreshKey}`}
            permission={currentPermission}
            onNavigate={setActiveModule}
          />
        );
      case 'compras':
        return <PurchasesView key={`pur-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'equipe':
        return <TeamView key={`team-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'indicadores':
        return <ReliabilityView key={`rel-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'tpm':
        return <TpmView key={`tpm-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'notificacoes':
        return (
          <NotificationsView
            key={`notif-${tenantRefreshKey}`}
            onOpenNotification={handleOpenNotification}
            onMarkAllRead={handleMarkNotificationsRead}
            onMergeDecision={handleMergeDecision}
            refreshKey={notifRefreshKey}
          />
        );
      case 'administracao':
        return <AdminView key={`adm-${tenantRefreshKey}`} permission={currentPermission} />;
      default:
        return null;
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Banner fixo quando o Dono do Sistema entra em uma empresa cliente */}
      {user.isSuperAdmin && impersonatedCompany && (
        <div className="sticky top-0 z-50 bg-indigo-700 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-medium">
            <Crown className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              Você está acessando a empresa <strong>{impersonatedCompany.name}</strong> como dono
              do sistema
            </span>
          </div>
          <button
            type="button"
            onClick={handleOwnerExitCompany}
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 transition-colors shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao Painel do Dono
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Overlay mobile */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* Barra Lateral Escura */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <Factory className="h-6 w-6 text-blue-500 shrink-0" />
              <div className="min-w-0">
                <span className="font-display text-base font-bold tracking-tight text-white block truncate">
                  {company?.name || 'ManutPro ERP'}
                </span>
                <span className="text-[10px] font-medium text-slate-400 block truncate">
                  ManutPro ERP
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Fechar menu"
              className="lg:hidden rounded p-1 text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav aria-label="Módulos do sistema" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveModule(item.key);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'notificacoes' && unreadCount > 0 && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        active ? 'bg-blue-700 text-white' : 'bg-red-600 text-white'
                      }`}
                    >
                      {unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-800 p-4 text-xs">
            <p className="font-semibold text-white truncate">{user.name}</p>
            <p className="text-slate-400 truncate">{effectiveProfile.name}</p>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair do Sistema
            </button>
          </div>
        </aside>

        {/* Conteúdo Principal */}
        <div className="flex-1 flex flex-col min-w-0">
          <header
            className={`sticky z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 py-3 ${
              user.isSuperAdmin && impersonatedCompany ? 'top-10' : 'top-0'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Abrir menu lateral"
                className="lg:hidden rounded-md border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
                  {currentNav?.label || 'ManutPro ERP'}
                </h1>
                <p className="text-xs text-slate-500 truncate hidden sm:block">
                  {company?.name || 'Empresa Cliente'} · Perfil ativo: {effectiveProfile.name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {(realProfile?.slug === 'admin' || user.isSuperAdmin) && profiles.length > 0 && (
                <div className="hidden md:flex items-center gap-2">
                  <label
                    htmlFor="sim-profile"
                    className="text-xs font-medium text-slate-500 whitespace-nowrap"
                  >
                    Testar Perfil:
                  </label>
                  <select
                    id="sim-profile"
                    value={effectiveProfile.slug}
                    onChange={(e) => handleSimulateProfile(e.target.value as ProfileSlug)}
                    className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
                  >
                    {profiles.map((p) => (
                      <option key={p.id} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="relative" ref={bellContainerRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    if (next) refreshNotifications();
                  }}
                  aria-label="Notificações"
                  aria-expanded={notifOpen}
                  className="relative rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-[22rem] sm:w-[26rem] max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white shadow-lg z-50 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-2.5 bg-slate-50">
                      <span className="text-xs font-semibold text-slate-900">
                        Central de Notificações ({unreadCount} não lidas)
                      </span>
                      <button
                        type="button"
                        onClick={handleMarkNotificationsRead}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline whitespace-nowrap"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Marcar todas como lidas
                      </button>
                    </div>

                    <div className="border-b border-slate-100 px-3.5 py-2 bg-white">
                      <select
                        aria-label="Filtrar notificações no painel"
                        value={notifTypeFilter}
                        onChange={(e) => setNotifTypeFilter(e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                      >
                        <option value="">Todos os tipos de notificação</option>
                        {CLIENT_NOTIFICATION_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {NOTIFICATION_TYPE_META[t].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                      {popoverNotifications.length === 0 ? (
                        <p className="p-6 text-xs text-slate-500 text-center">
                          Nenhuma notificação para este filtro.
                        </p>
                      ) : (
                        popoverNotifications.slice(0, 12).map((n) => {
                          const isEmergency = n.type === 'os_emergencial';
                          const isPendingMerge =
                            n.type === 'preventivas_agrupaveis' &&
                            n.mergeData?.decision === 'pendente';

                          return (
                            <div
                              key={n.id}
                              className={`px-3.5 py-2.5 text-xs transition-colors ${
                                isEmergency
                                  ? n.read
                                    ? 'bg-red-50/40'
                                    : 'bg-red-50'
                                  : n.read
                                    ? 'bg-white opacity-80'
                                    : 'bg-blue-50/40'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleOpenNotification(n)}
                                className="w-full text-left flex items-start gap-2.5 hover:opacity-95"
                              >
                                <div className="mt-0.5 shrink-0">
                                  {getNotificationIcon(n.type, 'h-4 w-4')}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p
                                      className={`font-semibold truncate ${
                                        isEmergency ? 'text-red-800' : 'text-slate-900'
                                      }`}
                                    >
                                      {n.title}
                                    </p>
                                    <span
                                      className={`shrink-0 text-[10px] font-semibold ${
                                        n.read
                                          ? 'text-slate-400'
                                          : isEmergency
                                            ? 'text-red-700'
                                            : 'text-blue-600'
                                      }`}
                                    >
                                      {n.read ? 'Lida' : 'Nova'}
                                    </span>
                                  </div>
                                  <p
                                    className={`mt-0.5 leading-snug ${
                                      isEmergency ? 'text-red-900' : 'text-slate-600'
                                    }`}
                                  >
                                    {n.message}
                                  </p>
                                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                    <span className="font-mono tabular-nums">
                                      {formatDateTimeBR(n.createdAt)}
                                    </span>
                                    {n.assetTag && (
                                      <span className="font-mono font-semibold text-slate-700 truncate">
                                        {n.assetTag}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              {isPendingMerge && (
                                <div className="mt-2 ml-6 flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={mergeBusyId === n.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMergeDecision(n.id, 'juntas');
                                    }}
                                    className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <Check className="h-3 w-3" /> Juntar e executar juntas
                                  </button>
                                  <button
                                    type="button"
                                    disabled={mergeBusyId === n.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMergeDecision(n.id, 'separadas');
                                    }}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                                  >
                                    Manter separadas
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="border-t border-slate-200 bg-slate-50 px-3.5 py-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModule('notificacoes');
                          setNotifOpen(false);
                        }}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Ver página Notificações (histórico e preferências)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto space-y-4">
            {company &&
              company.onboardingCompleted === false &&
              (realProfile?.slug === 'admin' || user.isSuperAdmin) && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-blue-900">
                    <Rocket className="h-4 w-4 text-blue-700 shrink-0" />
                    <span>
                      <strong>Implantação pendente para {company.name}:</strong> finalize o passo a
                      passo guiado para cadastrar áreas, tipos, máquinas, equipe e o primeiro plano
                      preventivo.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnboardingOpen(true)}
                    className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    Abrir Onboarding
                  </button>
                </div>
              )}
            {renderActiveModule()}
          </main>
        </div>
      </div>

      {onboardingOpen && company && (
        <OnboardingWizard
          companyName={company.name}
          onClose={() => setOnboardingOpen(false)}
          onCompleted={() => {
            setOnboardingOpen(false);
            loadMe().catch(() => {});
            setTenantRefreshKey((k) => k + 1);
          }}
        />
      )}

      {/* Toast flutuante destacado de OS Emergencial para Gestor e Supervisor */}
      {emergencyToast && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed bottom-4 right-4 z-50 w-[23rem] max-w-[calc(100vw-2rem)] rounded-lg border border-red-700 bg-red-600 p-4 text-white shadow-xl"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="h-5 w-5 shrink-0 text-white mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide">Alerta de Emergência</p>
                <button
                  type="button"
                  aria-label="Fechar alerta emergencial"
                  onClick={() => setDismissedToastIds((ids) => [...ids, emergencyToast.id])}
                  className="rounded p-0.5 text-red-100 hover:bg-red-700 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-sm font-semibold">{emergencyToast.title}</p>
              <p className="mt-0.5 text-xs text-red-50 leading-snug">{emergencyToast.message}</p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenNotification(emergencyToast)}
                  className="rounded bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                >
                  Abrir OS Emergencial
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedToastIds((ids) => [...ids, emergencyToast.id])}
                  className="rounded border border-red-300 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap"
                >
                  Dispensar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
