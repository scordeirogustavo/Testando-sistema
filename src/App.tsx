import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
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
  ApiError,
  getSelectedCompanyId,
} from './frontend/api.ts';
import { listOfflineMutations, registerOfflineSync } from './frontend/offline.ts';
import { LandingPage } from './frontend/components/LandingPage.tsx';
import { LoginView, type DemoAccountItem } from './frontend/components/LoginView.tsx';
import {
  darkFocusRing,
  lightFocusRing,
  useDrawerBehavior,
  UserAvatar,
} from './frontend/components/Navigation.tsx';
import { AdminView } from './frontend/modules/AdminView.tsx';
import { AssetsView } from './frontend/modules/AssetsView.tsx';
import { DashboardView } from './frontend/modules/DashboardView.tsx';
import { InventoryView } from './frontend/modules/InventoryView.tsx';
import { LearningView } from './frontend/modules/LearningView.tsx';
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
import { AgendaView, OperatorHomeView, TvView, ReportView, IntegrationsView, AdminExtrasView } from './frontend/modules/DisponzoViews.tsx';
import { HelpView, HelpButton } from './frontend/components/Help.tsx';
import { DisponzoLogo } from './frontend/components/DisponzoLogo.tsx';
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

type AppModuleKey = ModuleKey | 'aprendizado' | 'relatorios' | 'painel_tv' | 'integracoes' | 'admin_extras';

const NAV_ITEMS: Array<{
  key: AppModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Início', icon: LayoutDashboard },
  { key: 'agenda', label: 'Agenda', icon: CalendarCheck2 },
  { key: 'ativos', label: 'Ativos / Equipamentos', icon: Cpu },
  { key: 'solicitacoes', label: 'Solicitações', icon: ClipboardList },
  { key: 'ordens_servico', label: 'Ordens de Serviço', icon: Wrench },
  { key: 'preventivas', label: 'Planejadas', icon: CalendarCheck2 },
  { key: 'estoque', label: 'Estoque / Almox.', icon: Boxes },
  { key: 'compras', label: 'Compras', icon: ShoppingBag },
  { key: 'equipe', label: 'Equipe Técnica', icon: Users },
  { key: 'indicadores', label: 'Indicadores', icon: BarChart3 },
  // Só aparece se o Dono ativou o aprendizado para a empresa (desativado por padrão)
  { key: 'aprendizado', label: 'Aprendizado', icon: BrainCircuit },
  { key: 'tpm', label: 'TPM / Melhoria', icon: Sparkles },
  { key: 'notificacoes', label: 'Notificações', icon: Bell },
  { key: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { key: 'painel_tv', label: 'Painel de TV', icon: Factory },
  { key: 'integracoes', label: 'Integrações', icon: Cpu },
  { key: 'administracao', label: 'Administração', icon: Settings },
  { key: 'admin_extras', label: 'Permissões e configurações', icon: Users },
  { key: 'ajuda', label: 'Ajuda', icon: Bell },
];

/** Atalhos da barra inferior mobile (rótulos curtos para caber em 390px). */
const BOTTOM_NAV: Array<{ key: AppModuleKey; shortLabel: string }> = [
  { key: 'dashboard', shortLabel: 'Início' },
  { key: 'agenda', shortLabel: 'Agenda' },
  { key: 'ordens_servico', shortLabel: 'Ordens' },
  { key: 'notificacoes', shortLabel: 'Avisos' },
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
  const [configurationPending, setConfigurationPending] = useState<string[]>([]);
  const [offlinePending, setOfflinePending] = useState(0);

  const [realProfile, setRealProfile] = useState<Profile | null>(null);
  const [effectiveProfile, setEffectiveProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifTypeFilter, setNotifTypeFilter] = useState<string>('');
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  const [dismissedToastIds, setDismissedToastIds] = useState<number[]>([]);
  const [mergeBusyId, setMergeBusyId] = useState<number | null>(null);
  const [activeModule, setActiveModule] = useState<AppModuleKey>('dashboard');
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

  // Gaveta mobile: Esc fecha e a rolagem do fundo trava enquanto aberta.
  useDrawerBehavior(sidebarOpen, setSidebarOpen);

  const refreshStatus = useCallback(async () => {
    const status = await apiRequest<{
      needsAdminSetup: boolean;
      adminEmail: string;
      demoAccounts: DemoAccountItem[];
      demoMode: boolean;
    }>('/auth/status');
    setConfigurationPending([]);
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
    setSidebarOpen(false);
    setNotifOpen(false);
  }, []);

  useEffect(() => {
    refreshStatus().catch((error) => {
      if (error instanceof ApiError && error.configurationPending) setConfigurationPending(error.missing ?? []);
      setAuthStatus((s) => ({ ...s, loaded: true }));
    });
    const refreshOffline = () => { void listOfflineMutations().then((items) => setOfflinePending(items.length)).catch(() => undefined); };
    refreshOffline();
    window.addEventListener('disponzo:offline-changed', refreshOffline);
    const stopOfflineSync = registerOfflineSync(() => getSelectedCompanyId());
    setUnauthorizedHandler(() => {
      clearSessionState();
    });
    setBlockedHandler((info) => {
      clearSessionState();
      setBlockedInfo(info);
      setPublicView('login');
    });
    return () => {
      window.removeEventListener('disponzo:offline-changed', refreshOffline);
      stopOfflineSync();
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
    window.addEventListener('disponzo:notifications-changed', onChanged);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('disponzo:notifications-changed', onChanged);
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
      features?: Record<string, boolean>;
    }>('/auth/me');
    setUser(me.user);
    setCompany(me.company);
    setRealProfile(me.profile);
    setEffectiveProfile(me.effectiveProfile);
    setProfiles(me.profiles.filter((p) => p.slug !== 'super_admin'));
    setNotifications(me.notifications);
    setUnreadCount(me.unreadCount);
    if (me.features) setFeatures(me.features);
    setNotifRefreshKey((k) => k + 1);

    const allowedByPlan = (mod: AppModuleKey) => {
      if (mod === 'aprendizado') return me.company?.learningEnabled === true;
      if (me.user.isSuperAdmin || mod === 'notificacoes' || mod === 'ajuda' || mod === 'agenda') return true;
      if (mod === 'relatorios' || mod === 'painel_tv' || mod === 'integracoes' || mod === 'admin_extras') return true;
      if (!me.company?.enabledModules?.length) return true;
      return me.company.enabledModules.includes(mod);
    };
    const canView = (mod: AppModuleKey) =>
      mod === 'aprendizado'
        ? Boolean(me.effectiveProfile.permissions.indicadores?.view)
        : mod === 'relatorios' ? Boolean(me.features?.relatorios ?? me.effectiveProfile.permissions.indicadores?.view)
        : mod === 'painel_tv' ? Boolean(me.features?.painel_tv ?? me.effectiveProfile.permissions.dashboard?.view)
        : mod === 'integracoes' || mod === 'admin_extras' ? Boolean(me.user.isSuperAdmin || me.effectiveProfile.permissions.administracao?.view)
        : Boolean(me.effectiveProfile.permissions[mod]?.view);
    const firstAllowed = NAV_ITEMS.find((n) => canView(n.key) && allowedByPlan(n.key));
    const canViewActive = canView(activeModule) && allowedByPlan(activeModule);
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
    features?: Record<string, boolean>;
  }) {
    setBlockedInfo(null);
    setAuthToken(payload.token);
    setSimulatedProfile(null);
    setImpersonatedCompany(null);
    setUser(payload.user);
    setRealProfile(payload.profile);
    setEffectiveProfile(payload.effectiveProfile);
    setProfiles(payload.profiles.filter((p) => p.slug !== 'super_admin'));
    if (payload.features) setFeatures(payload.features);
    setDismissedToastIds([]);

    if (payload.user.isSuperAdmin) {
      // Ambiente 1: Dono cai direto no Painel do Dono
      setSelectedCompanyId(null);
      setCompany(null);
    } else {
      // Ambiente 2: Cliente cai direto no ERP isolado da própria empresa
      setSelectedCompanyId(null);
      setCompany(payload.company || null);
      const firstAllowed = NAV_ITEMS.find(
        (n) => n.key !== 'aprendizado' && n.key !== 'relatorios' && n.key !== 'painel_tv' && n.key !== 'integracoes' && n.key !== 'admin_extras' && payload.effectiveProfile.permissions[n.key]?.view,
      );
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
        Carregando Disponzo...
      </div>
    );
  }

  if (configurationPending.length) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 px-4">
        <div className="max-w-lg rounded-2xl bg-white p-6 shadow-sm border border-amber-200">
          <h1 className="text-xl font-bold text-slate-900">Disponzo em configuração</h1>
          <p className="mt-2 text-sm text-slate-600">A página abriu, mas o acesso está bloqueado até concluir a configuração segura do servidor. Nenhum dado foi liberado.</p>
          <p className="mt-3 text-sm text-slate-700">Falta configurar: <strong>{configurationPending.join(', ')}</strong>.</p>
          <p className="mt-2 text-xs text-slate-500">Cadastre os valores no painel seguro da hospedagem/AI Studio. Nunca envie segredos no chat.</p>
        </div>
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
  const learningEnabled = company?.learningEnabled === true;
  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.key === 'aprendizado') {
      // Desativado por padrão: sem flag do Dono, o item nem existe no menu.
      return learningEnabled && Boolean(effectiveProfile.permissions.indicadores?.view);
    }
    if (item.key === 'relatorios') return Boolean(features.relatorios ?? effectiveProfile.permissions.indicadores?.view);
    if (item.key === 'painel_tv') return Boolean(features.painel_tv ?? effectiveProfile.permissions.dashboard?.view);
    if (item.key === 'integracoes' || item.key === 'admin_extras') {
      return Boolean(user.isSuperAdmin || effectiveProfile.permissions.administracao?.view);
    }
    if (!effectiveProfile.permissions[item.key]?.view) return false;
    if (!user.isSuperAdmin && company?.enabledModules?.length) {
      if (item.key !== 'notificacoes' && item.key !== 'ajuda' && item.key !== 'agenda' && !company.enabledModules.includes(item.key)) {
        return false;
      }
    }
    return true;
  });
  const currentNav = NAV_ITEMS.find((n) => n.key === activeModule) || visibleNav[0];
  const currentPermission =
    activeModule === 'aprendizado' || activeModule === 'relatorios'
      ? effectiveProfile.permissions.indicadores
      : activeModule === 'painel_tv'
        ? effectiveProfile.permissions.dashboard
        : activeModule === 'integracoes' || activeModule === 'admin_extras'
          ? effectiveProfile.permissions.administracao
          : effectiveProfile.permissions[activeModule] || {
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
        if ((effectiveProfile!.slug === 'tecnico' || effectiveProfile!.slug === 'operador') && !user!.isSuperAdmin) {
          return <OperatorHomeView key={`op-${tenantRefreshKey}`} userName={user!.name} features={features} profileSlug={effectiveProfile!.slug} isOwner={false} onNavigate={(m: string) => setActiveModule(m as AppModuleKey)} />;
        }
        return <DashboardView key={`dash-${tenantRefreshKey}`} onNavigate={setActiveModule} />;
      case 'agenda':
        return <AgendaView key={`agenda-${tenantRefreshKey}`} features={features} profileSlug={effectiveProfile!.slug} isOwner={Boolean(user!.isSuperAdmin)} />;
      case 'ajuda':
        return <HelpView key={`help-${tenantRefreshKey}`} features={features} isOwner={Boolean(user!.isSuperAdmin)} />;
      case 'relatorios':
        return <ReportView key={`rep-${tenantRefreshKey}`} features={features} />;
      case 'painel_tv':
        return <TvView key={`tv-${tenantRefreshKey}`} />;
      case 'integracoes':
        return <IntegrationsView key={`int-${tenantRefreshKey}`} />;
      case 'admin_extras':
        return <AdminExtrasView key={`admex-${tenantRefreshKey}`} isOwner={Boolean(user!.isSuperAdmin)} />;
      case 'ativos':
        return <AssetsView key={`assets-${tenantRefreshKey}`} permission={currentPermission} />;
      case 'solicitacoes':
        return (
          <RequestsView key={`req-${tenantRefreshKey}`} permission={currentPermission} learningEnabled={learningEnabled} />
        );
      case 'ordens_servico':
        return (
          <WorkOrdersView key={`wo-${tenantRefreshKey}`} permission={currentPermission} learningEnabled={learningEnabled} />
        );
      case 'preventivas':
        return (
          <PreventivesView key={`prev-${tenantRefreshKey}`} permission={currentPermission} learningEnabled={learningEnabled} />
        );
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
      case 'aprendizado':
        // Segunda trava: mesmo com estado forçado, sem flag não renderiza nada.
        return learningEnabled ? <LearningView key={`learn-${tenantRefreshKey}`} /> : null;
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
    <div className="min-h-screen bg-slate-50 flex flex-col overflow-x-clip">
      {offlinePending > 0 && (
        <div className="bg-amber-100 text-amber-950 px-4 py-2 text-center text-xs sm:text-sm font-medium">
          {offlinePending} ação(ões) do mecânico aguardando sincronização neste aparelho.
        </div>
      )}
      {/* Banner quando o Dono do Sistema entra em uma empresa cliente.
          Não é fixo: a barra superior é a única fixa, sem sobreposição. */}
      {user.isSuperAdmin && impersonatedCompany && (
        <div className="bg-indigo-700 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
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
        {/* Fundo escurecido da gaveta mobile: tocar fora fecha */}
        {sidebarOpen && (
          <div
            aria-hidden="true"
            className="no-print fixed inset-0 z-40 bg-slate-900/60 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/*
          Navegação principal.
          Mobile: gaveta lateral sobre o conteúdo (fechada por padrão).
          Desktop (lg+): barra lateral fixa (sticky) como antes.
        */}
        <aside
          id="erp-sidebar"
          aria-label="Navegação principal"
          className={`fixed inset-y-0 left-0 z-50 flex w-[min(18rem,85vw)] flex-col bg-slate-900 text-slate-100 shadow-2xl transition-[transform,visibility] duration-200 ease-out lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-64 lg:shrink-0 lg:shadow-none lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full max-lg:invisible'
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 lg:px-5 lg:py-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                <Factory className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <span className="font-display text-base font-bold tracking-tight text-white block truncate">
                  Disponzo
                </span>
                <span className="text-[11px] font-medium text-slate-400 block truncate">
                  {company?.name || 'Empresa Cliente'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Fechar menu"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden ${darkFocusRing}`}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav aria-label="Módulos do sistema" className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setActiveModule(item.key);
                    setSidebarOpen(false);
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 whitespace-nowrap rounded-md px-3 py-2.5 text-sm font-medium transition-colors ${darkFocusRing} ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'notificacoes' && unreadCount > 0 && (
                    <span
                      aria-label={`${unreadCount} não lidas`}
                      className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                        active ? 'bg-blue-700 text-white' : 'bg-red-600 text-white'
                      }`}
                    >
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Usuário, cargo e empresa ficam na gaveta/sidebar, não na tela principal */}
          <div className="border-t border-slate-800 p-4">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar name={user.name} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{user.name}</p>
                <p className="truncate text-xs text-slate-400">
                  {effectiveProfile.name}
                  {company?.name ? ` · ${company.name}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-white ${darkFocusRing}`}
            >
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </aside>

        {/* Conteúdo Principal */}
        <div className="flex-1 flex flex-col min-w-0">
          {/*
            Barra superior fixa e compacta.
            Mobile: hambúrguer + logo Disponzo + sino + avatar.
            Desktop: título do módulo + perfil ativo (como antes).
          */}
          <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:px-4 lg:min-h-0 lg:px-6 lg:py-3">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Abrir menu"
                aria-expanded={sidebarOpen}
                aria-controls="erp-sidebar"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 lg:hidden ${lightFocusRing}`}
              >
                <Menu className="h-6 w-6" />
              </button>
              <div className="flex items-center gap-2 min-w-0 lg:hidden">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                  <Factory className="h-4.5 w-4.5" />
                </span>
                <span className="font-display text-base font-bold tracking-tight text-slate-900">
                  Disponzo
                </span>
              </div>
              <div className="hidden min-w-0 lg:block">
                <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
                  {currentNav?.label || 'Disponzo'}
                </h1>
                <p className="text-xs text-slate-500 truncate">
                  {company?.name || 'Empresa Cliente'} · Perfil ativo: {effectiveProfile.name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 lg:gap-3">
              {(realProfile?.slug === 'admin' || user.isSuperAdmin) && profiles.length > 0 && (
                <div className="hidden lg:flex items-center gap-2">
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
                  aria-label={
                    unreadCount > 0
                      ? `Notificações, ${unreadCount} não lidas`
                      : 'Notificações'
                  }
                  aria-expanded={notifOpen}
                  className={`relative flex h-11 w-11 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:h-10 lg:w-10 ${lightFocusRing}`}
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed inset-x-3 top-[4.25rem] z-50 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]">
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

              {/* Avatar mobile: abre a gaveta com nome/cargo/empresa e Sair */}
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label={`Abrir menu do usuário ${user.name}`}
                aria-expanded={sidebarOpen}
                aria-controls="erp-sidebar"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full lg:hidden ${lightFocusRing}`}
              >
                <UserAvatar name={user.name} />
              </button>
            </div>
          </header>

          {/* pb extra no mobile para a barra inferior não cobrir o conteúdo */}
          <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 p-4 pb-24 lg:p-6">
            {/* Título do módulo no mobile (a barra superior mostra a logo) */}
            <h1 className="font-display text-lg font-semibold text-slate-900 lg:hidden">
              {currentNav?.label || 'Disponzo'}
            </h1>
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

      {/*
        Barra inferior mobile com os atalhos mais usados + Menu (gaveta completa).
        Só aparece abaixo de lg; o conteúdo tem padding inferior para não ficar coberto.
      */}
      <nav
        aria-label="Atalhos principais"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto grid max-w-xl grid-flow-col auto-cols-fr">
          {BOTTOM_NAV.filter((b) => visibleNav.some((n) => n.key === b.key)).map((b) => {
            const item = NAV_ITEMS.find((n) => n.key === b.key)!;
            const Icon = item.icon;
            const active = activeModule === b.key;
            return (
              <button
                key={b.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                onClick={() => {
                  setActiveModule(b.key);
                  setSidebarOpen(false);
                }}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium leading-tight ${lightFocusRing} ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {b.key === 'notificacoes' && unreadCount > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-0.5 font-mono text-[9px] font-bold text-white tabular-nums">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-center">{b.shortLabel}</span>
                {active && (
                  <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-blue-600" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir menu completo"
            aria-expanded={sidebarOpen}
            aria-controls="erp-sidebar"
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium leading-tight text-slate-500 hover:text-slate-800 ${lightFocusRing}`}
          >
            <Menu className="h-5 w-5" />
            <span className="w-full truncate text-center">Menu</span>
          </button>
        </div>
      </nav>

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
          className="fixed bottom-20 right-4 z-[60] w-[23rem] max-w-[calc(100vw-2rem)] rounded-lg border border-red-700 bg-red-600 p-4 text-white shadow-xl lg:bottom-4"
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
