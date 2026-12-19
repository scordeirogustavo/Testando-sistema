import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  DollarSign,
  Edit3,
  ExternalLink,
  History,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  darkFocusRing,
  lightFocusRing,
  useDrawerBehavior,
  UserAvatar,
} from '../components/Navigation.tsx';
import {
  COMPANY_STATUS_LABELS,
  INVOICE_STATUS_LABELS,
  MODULE_META,
  NOTIFICATION_TYPE_META,
  OWNER_NOTIFICATION_TYPES,
  PAYMENT_METHOD_LABELS,
  formatCurrencyBRL,
  formatDateBR,
  formatDateTimeBR,
  type AuditLogItem,
  type AuthUser,
  type CompanySettings,
  type CompanyStatus,
  type Invoice,
  type InvoiceStatus,
  type ModuleKey,
  type NotificationItem,
  type NotificationType,
  type OwnerDashboardData,
  type OwnerModuleKey,
  type PaymentMethod,
  type PlatformSettings,
  type SubscriptionPlan,
} from '../types.ts';

const OWNER_NAV: Array<{
  key: OwnerModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Dashboard do Negócio', icon: LayoutDashboard },
  { key: 'empresas', label: 'Empresas Clientes', icon: Building2 },
  { key: 'planos', label: 'Planos de Assinatura', icon: Layers },
  { key: 'pagamentos', label: 'Pagamentos & Faturas', icon: CreditCard },
  { key: 'notificacoes', label: 'Notificações', icon: Bell },
  { key: 'auditoria', label: 'Auditoria de Acessos', icon: History },
];

export function OwnerConsole({
  user,
  onEnterCompany,
  onLogout,
}: {
  user: AuthUser;
  onEnterCompany: (company: CompanySettings) => void;
  onLogout: () => void;
}) {
  const [activeTab, setActiveTab] = useState<OwnerModuleKey>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Gaveta mobile/tablet: Esc fecha e a rolagem do fundo trava enquanto aberta.
  useDrawerBehavior(mobileMenuOpen, setMobileMenuOpen);

  const [dashboard, setDashboard] = useState<OwnerDashboardData | null>(null);
  const [companies, setCompanies] = useState<CompanySettings[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceSummary, setInvoiceSummary] = useState({ received: 0, pending: 0, overdue: 0 });
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>({
    overdueDaysToBlock: 5,
    trialEndingAlertDays: 5,
    invoiceDueAlertDays: 5,
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [bellOpen, setBellOpen] = useState(false);
  const [bellFilter, setBellFilter] = useState('');
  const bellRef = useRef<HTMLDivElement>(null);

  // Filters
  const [companySearch, setCompanySearch] = useState('');
  const [companyStatusFilter, setCompanyStatusFilter] = useState('');
  const [invCompanyFilter, setInvCompanyFilter] = useState('');
  const [invStatusFilter, setInvStatusFilter] = useState('');
  const [invMonthFilter, setInvMonthFilter] = useState('');
  const [notifTypeFilter, setNotifTypeFilter] = useState('');
  const [onlyImpersonation, setOnlyImpersonation] = useState(false);

  // Modals
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<CompanySettings | null>(null);
  const [companyForm, setCompanyForm] = useState({
    razaoSocial: '',
    name: '',
    cnpj: '',
    address: '',
    city: '',
    state: 'SP',
    phone: '',
    email: '',
    responsibleName: '',
    planId: 2,
    monthlyValue: 399,
    billingDueDay: 10,
    trialDays: 14,
    status: 'em_teste' as CompanyStatus,
    learningEnabled: false,
    adminName: '',
    adminEmail: '',
    adminPassword: '',
  });
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [planForm, setPlanForm] = useState({
    name: '',
    description: '',
    monthlyPrice: 199,
    maxUsers: 10,
    maxEquipment: 50,
    enabledModules: [
      'dashboard',
      'ativos',
      'solicitacoes',
      'ordens_servico',
      'preventivas',
      'notificacoes',
    ] as ModuleKey[],
  });

  const [payModalInvoice, setPayModalInvoice] = useState<Invoice | null>(null);
  const [payForm, setPayForm] = useState({
    paidAmount: 0,
    paymentMethod: 'pix' as PaymentMethod,
    paidAt: '2026-12-17',
    notes: '',
  });

  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings>({
    overdueDaysToBlock: 5,
    trialEndingAlertDays: 5,
    invoiceDueAlertDays: 5,
  });

  const showToast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ text, kind });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const qs = notifTypeFilter ? `?type=${encodeURIComponent(notifTypeFilter)}` : '';
      const res = await apiRequest<{
        notifications: NotificationItem[];
        unreadCount: number;
      }>(`/owner/notifications${qs}`);
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // silent polling
    }
  }, [notifTypeFilter]);

  const loadDashboard = useCallback(async () => {
    const res = await apiRequest<OwnerDashboardData>('/owner/dashboard');
    setDashboard(res);
    setPlatformSettings(res.platformSettings);
    setSettingsDraft(res.platformSettings);
    setUnreadCount(res.ownerUnreadCount);
  }, []);

  const loadCompanies = useCallback(async () => {
    const res = await apiRequest<{ companies: CompanySettings[]; plans: SubscriptionPlan[] }>(
      '/companies',
    );
    setCompanies(res.companies);
    setPlans(res.plans);
  }, []);

  const loadInvoices = useCallback(async () => {
    const params = new URLSearchParams();
    if (invCompanyFilter) params.set('companyId', invCompanyFilter);
    if (invStatusFilter) params.set('status', invStatusFilter);
    if (invMonthFilter) params.set('month', invMonthFilter);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await apiRequest<{
      invoices: Invoice[];
      summary: { received: number; pending: number; overdue: number };
      platformSettings: PlatformSettings;
    }>(`/owner/invoices${qs}`);
    setInvoices(res.invoices);
    setInvoiceSummary(res.summary);
    setPlatformSettings(res.platformSettings);
    setSettingsDraft(res.platformSettings);
  }, [invCompanyFilter, invStatusFilter, invMonthFilter]);

  const loadAudit = useCallback(async () => {
    const qs = onlyImpersonation ? '?onlyImpersonation=true' : '';
    const res = await apiRequest<{ auditLogs: AuditLogItem[] }>(`/owner/audit-logs${qs}`);
    setAuditLogs(res.auditLogs);
  }, [onlyImpersonation]);

  useEffect(() => {
    loadDashboard().catch((err) => showToast(err.message, 'err'));
    loadCompanies().catch(() => undefined);
    loadNotifications().catch(() => undefined);
  }, [loadDashboard, loadCompanies, loadNotifications, showToast]);

  useEffect(() => {
    if (activeTab === 'dashboard') loadDashboard().catch(() => undefined);
    if (activeTab === 'empresas' || activeTab === 'planos') loadCompanies().catch(() => undefined);
    if (activeTab === 'pagamentos') {
      loadInvoices().catch(() => undefined);
      loadCompanies().catch(() => undefined);
    }
    if (activeTab === 'notificacoes') loadNotifications().catch(() => undefined);
    if (activeTab === 'auditoria') loadAudit().catch(() => undefined);
  }, [activeTab, loadDashboard, loadCompanies, loadInvoices, loadNotifications, loadAudit]);

  useEffect(() => {
    const id = setInterval(() => {
      loadNotifications();
    }, 30000);
    return () => clearInterval(id);
  }, [loadNotifications]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  async function handleRecovery(company: CompanySettings, action: string) {
    const labels: Record<string, string> = {
      'temporary-password': 'gerar senha temporária para a conta principal',
      'reactivate-main': 'reativar a conta principal',
      'unlock-company': 'desbloquear a empresa',
      'restore-permissions': 'restaurar as permissões padrão da conta principal',
    };
    if (!window.confirm(`Recuperação de acesso — ${company.name}: ${labels[action]}? A ação fica registrada na auditoria.`)) return;
    try {
      const res = await apiRequest<{ message?: string; temporaryPassword?: string }>(
        `/owner/companies/${company.id}/recovery`,
        { method: 'POST', body: JSON.stringify({ action }) },
      );
      if (res.temporaryPassword) {
        window.prompt('Senha temporária (mostrada uma única vez). Repasse ao cliente; a troca é obrigatória no primeiro login:', res.temporaryPassword);
      }
      showToast(res.message || 'Recuperação de acesso concluída e auditada.', 'ok');
      loadCompanies().catch(() => undefined);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro na recuperação de acesso.', 'err');
    }
  }

  async function handleEnterCompany(company: CompanySettings) {
    try {
      const res = await apiRequest<{ company: CompanySettings }>(
        `/owner/enter-company/${company.id}`,
        { method: 'POST' },
      );
      onEnterCompany(res.company);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao entrar na empresa.', 'err');
    }
  }

  function openNewCompanyModal() {
    setEditingCompany(null);
    setCreatedInviteUrl(null);
    const defaultPlan = plans.find((p) => p.slug === 'profissional') || plans[0];
    setCompanyForm({
      razaoSocial: '',
      name: '',
      cnpj: '',
      address: '',
      city: '',
      state: 'SP',
      phone: '',
      email: '',
      responsibleName: '',
      planId: defaultPlan?.id || 2,
      monthlyValue: defaultPlan?.monthlyPrice ?? 399,
      billingDueDay: 10,
      trialDays: 14,
      status: 'em_teste',
      learningEnabled: false,
      adminName: '',
      adminEmail: '',
      adminPassword: '',
    });
    setCompanyModalOpen(true);
  }

  function openEditCompanyModal(c: CompanySettings) {
    setEditingCompany(c);
    setCreatedInviteUrl(null);
    setCompanyForm({
      razaoSocial: c.razaoSocial || '',
      name: c.name,
      cnpj: c.cnpj,
      address: c.address || '',
      city: c.city || '',
      state: c.state || 'SP',
      phone: c.phone || '',
      email: c.email || '',
      responsibleName: c.responsibleName || '',
      planId: c.planId || 1,
      monthlyValue: c.monthlyValue ?? 0,
      billingDueDay: c.billingDueDay ?? 10,
      trialDays: c.trialDays ?? 0,
      status: c.status || 'ativa',
      learningEnabled: c.learningEnabled === true,
      adminName: '',
      adminEmail: '',
      adminPassword: '',
    });
    setCompanyModalOpen(true);
  }

  async function saveCompany(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingCompany) {
        await apiRequest(`/companies/${editingCompany.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            razaoSocial: companyForm.razaoSocial,
            name: companyForm.name,
            cnpj: companyForm.cnpj,
            address: companyForm.address,
            city: companyForm.city,
            state: companyForm.state,
            phone: companyForm.phone,
            email: companyForm.email,
            responsibleName: companyForm.responsibleName,
            planId: Number(companyForm.planId),
            monthlyValue: Number(companyForm.monthlyValue),
            billingDueDay: Number(companyForm.billingDueDay),
            trialDays: Number(companyForm.trialDays),
            status: companyForm.status,
            learningEnabled: companyForm.learningEnabled,
          }),
        });
        showToast('Empresa atualizada com sucesso!');
        setCompanyModalOpen(false);
      } else {
        const res = await apiRequest<{ company: CompanySettings; inviteUrl: string }>(
          '/companies',
          {
            method: 'POST',
            body: JSON.stringify({
              ...companyForm,
              planId: Number(companyForm.planId),
              monthlyValue: Number(companyForm.monthlyValue),
              billingDueDay: Number(companyForm.billingDueDay),
              trialDays: Number(companyForm.trialDays),
            }),
          },
        );
        setCreatedInviteUrl(res.inviteUrl);
        showToast(`Empresa ${res.company.name} cadastrada com administrador criado!`);
      }
      await Promise.all([loadCompanies(), loadDashboard(), loadNotifications()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar empresa.', 'err');
    }
  }

  async function changeCompanyStatus(c: CompanySettings, status: CompanyStatus) {
    try {
      await apiRequest(`/companies/${c.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showToast(`Status de ${c.name} alterado para ${COMPANY_STATUS_LABELS[status].label}.`);
      await Promise.all([loadCompanies(), loadDashboard()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar status.', 'err');
    }
  }

  async function deleteCompany(c: CompanySettings) {
    if (!window.confirm(`Deseja excluir logicamente a empresa "${c.name}"?`)) return;
    try {
      await apiRequest(`/companies/${c.id}`, { method: 'DELETE' });
      showToast(`Empresa ${c.name} excluída logicamente.`);
      await Promise.all([loadCompanies(), loadDashboard()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao excluir empresa.', 'err');
    }
  }

  function openNewPlanModal() {
    setEditingPlan(null);
    setPlanForm({
      name: '',
      description: '',
      monthlyPrice: 299,
      maxUsers: 15,
      maxEquipment: 60,
      enabledModules: [
        'dashboard',
        'ativos',
        'solicitacoes',
        'ordens_servico',
        'preventivas',
        'estoque',
        'notificacoes',
      ],
    });
    setPlanModalOpen(true);
  }

  function openEditPlanModal(p: SubscriptionPlan) {
    setEditingPlan(p);
    setPlanForm({
      name: p.name,
      description: p.description,
      monthlyPrice: p.monthlyPrice,
      maxUsers: p.maxUsers,
      maxEquipment: p.maxEquipment,
      enabledModules: [...p.enabledModules],
    });
    setPlanModalOpen(true);
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingPlan) {
        await apiRequest(`/subscription-plans/${editingPlan.id}`, {
          method: 'PUT',
          body: JSON.stringify(planForm),
        });
        showToast('Plano atualizado com sucesso!');
      } else {
        await apiRequest('/subscription-plans', {
          method: 'POST',
          body: JSON.stringify(planForm),
        });
        showToast('Novo plano criado com sucesso!');
      }
      setPlanModalOpen(false);
      await loadCompanies();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar plano.', 'err');
    }
  }

  function togglePlanModule(key: ModuleKey) {
    setPlanForm((prev) => ({
      ...prev,
      enabledModules: prev.enabledModules.includes(key)
        ? prev.enabledModules.filter((m) => m !== key)
        : [...prev.enabledModules, key],
    }));
  }

  function openPayModal(inv: Invoice) {
    const remaining = Math.max(0, Number((inv.amount - inv.paidAmount).toFixed(2)));
    setPayModalInvoice(inv);
    setPayForm({
      paidAmount: remaining,
      paymentMethod: inv.paymentMethod || 'pix',
      paidAt: '2026-12-17',
      notes: '',
    });
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalInvoice) return;
    try {
      const res = await apiRequest<{ reactivated: boolean }>(
        `/owner/invoices/${payModalInvoice.id}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({
            paidAmount: Number(payForm.paidAmount),
            paymentMethod: payForm.paymentMethod,
            paidAt: payForm.paidAt,
            notes: payForm.notes,
          }),
        },
      );
      setPayModalInvoice(null);
      showToast(
        res.reactivated
          ? 'Pagamento registrado! A empresa inadimplente foi reativada automaticamente.'
          : 'Pagamento registrado com sucesso!',
      );
      await Promise.all([loadInvoices(), loadCompanies(), loadDashboard(), loadNotifications()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar pagamento.', 'err');
    }
  }

  async function cancelInvoice(inv: Invoice) {
    if (!window.confirm(`Cancelar fatura ${inv.referenceMonth} de ${inv.companyName}?`)) return;
    try {
      await apiRequest(`/owner/invoices/${inv.id}/cancel`, { method: 'PATCH' });
      showToast('Fatura cancelada.');
      await Promise.all([loadInvoices(), loadDashboard()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao cancelar fatura.', 'err');
    }
  }

  async function generateNextMonthInvoices() {
    try {
      const res = await apiRequest<{ generatedCount: number; referenceMonth: string }>(
        '/owner/invoices/generate-next',
        { method: 'POST', body: JSON.stringify({}) },
      );
      showToast(
        res.generatedCount > 0
          ? `${res.generatedCount} fatura(s) gerada(s) para ${res.referenceMonth}.`
          : `Todas as empresas elegíveis já possuem fatura para ${res.referenceMonth}.`,
      );
      await Promise.all([loadInvoices(), loadDashboard()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao gerar faturas.', 'err');
    }
  }

  async function savePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ platformSettings: PlatformSettings }>('/owner/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsDraft),
      });
      setPlatformSettings(res.platformSettings);
      showToast(
        `Regra salva: inadimplência automática após ${res.platformSettings.overdueDaysToBlock} dia(s) de atraso.`,
      );
      await Promise.all([loadInvoices(), loadCompanies(), loadDashboard(), loadNotifications()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao salvar configuração.', 'err');
    }
  }

  async function handleOwnerNotifClick(n: NotificationItem) {
    try {
      if (!n.read) {
        await apiRequest(`/owner/notifications/${n.id}/read`, { method: 'PATCH' });
      }
      setBellOpen(false);
      if (n.moduleLink === 'pagamentos') setActiveTab('pagamentos');
      else if (n.moduleLink === 'empresas') setActiveTab('empresas');
      await loadNotifications();
    } catch {
      // ignore
    }
  }

  async function markAllOwnerNotifsRead() {
    await apiRequest('/owner/notifications/read-all', { method: 'PATCH' });
    await loadNotifications();
    showToast('Todas as notificações marcadas como lidas.');
  }

  const filteredCompanies = companies.filter((c) => {
    if (companyStatusFilter && c.status !== companyStatusFilter) return false;
    if (companySearch.trim()) {
      const q = companySearch.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.razaoSocial || '').toLowerCase().includes(q) ||
        c.cnpj.toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const bellItems = bellFilter
    ? notifications.filter((n) => n.type === bellFilter)
    : notifications;

  const activeTitle = OWNER_NAV.find((n) => n.key === activeTab)?.label || 'Painel do Dono';

  return (
    <div className="min-h-screen bg-slate-100 flex overflow-x-clip">
      {/* Fundo escurecido da gaveta mobile/tablet: tocar fora fecha */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          className="no-print fixed inset-0 z-40 bg-slate-900/60 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/*
        Navegação do Painel do Dono.
        Celular/tablet (< lg): gaveta lateral sobre o conteúdo, fechada por padrão.
        Computador (lg+): barra lateral fixa (sticky), como antes.
      */}
      <aside
        id="owner-sidebar"
        aria-label="Navegação do Painel do Dono"
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(18rem,85vw)] flex-col border-r border-slate-800 bg-slate-950 text-slate-100 shadow-2xl transition-[transform,visibility] duration-200 ease-out lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-64 lg:shrink-0 lg:shadow-none lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full max-lg:invisible'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 lg:h-16 lg:px-5 lg:py-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Crown className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold tracking-tight text-white truncate">
                Disponzo SaaS
              </p>
              <p className="text-[11px] font-medium text-indigo-300 truncate">Painel do Dono</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fechar menu"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden ${darkFocusRing}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Módulos do Painel do Dono" className="flex-1 overflow-y-auto p-3 space-y-1">
          {OWNER_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setActiveTab(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${darkFocusRing} ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.key === 'notificacoes' && unreadCount > 0 && (
                  <span
                    aria-label={`${unreadCount} não lidas`}
                    className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white"
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Dono, e-mail e Sair ficam na gaveta/sidebar, não na tela principal */}
        <div className="border-t border-slate-800 p-4">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar name={user.name} className="bg-indigo-600 text-white" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs text-slate-400">
                Dono do sistema · {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800 hover:text-white ${darkFocusRing}`}
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/*
          Barra superior fixa e compacta.
          Celular/tablet: hambúrguer + logo Disponzo + sino + avatar.
          Computador: título da seção (como antes).
        */}
        <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur sm:px-4 lg:h-16 lg:px-6 lg:py-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              aria-expanded={mobileMenuOpen}
              aria-controls="owner-sidebar"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 lg:hidden ${lightFocusRing}`}
            >
              <Menu className="h-6 w-6" />
            </button>
            <div className="flex items-center gap-2 min-w-0 lg:hidden">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Crown className="h-4.5 w-4.5" />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block font-display text-base font-bold tracking-tight text-slate-900">
                  Disponzo
                </span>
                <span className="block text-[10px] font-medium text-indigo-600">
                  Painel do Dono
                </span>
              </span>
            </div>
            <div className="hidden min-w-0 lg:block">
              <h1 className="font-display text-lg font-semibold text-slate-900 truncate">
                {activeTitle}
              </h1>
              <p className="text-xs text-slate-500 truncate">
                Gestão comercial, financeira e acesso às empresas clientes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 lg:gap-3">
            {/* Bell Dropdown */}
            <div ref={bellRef} className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((o) => !o)}
                aria-label={
                  unreadCount > 0
                    ? `Notificações do Dono, ${unreadCount} não lidas`
                    : 'Notificações do Dono'
                }
                aria-expanded={bellOpen}
                className={`relative flex h-11 w-11 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:h-10 lg:w-10 ${lightFocusRing}`}
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute right-0.5 top-0.5 min-w-[18px] h-[18px] rounded-full bg-red-600 px-1 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="fixed inset-x-3 top-[4.25rem] z-50 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[360px]">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                    <span className="text-sm font-semibold text-slate-900">
                      Alertas do Negócio ({unreadCount})
                    </span>
                    <button
                      type="button"
                      onClick={markAllOwnerNotifsRead}
                      className="text-xs font-semibold text-indigo-700 hover:underline flex items-center gap-1"
                    >
                      <CheckCheck className="h-3.5 w-3.5" /> Ler todas
                    </button>
                  </div>
                  <div className="px-3 py-2 border-b border-slate-100">
                    <select
                      value={bellFilter}
                      onChange={(e) => setBellFilter(e.target.value)}
                      className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700"
                    >
                      <option value="">Todos os tipos</option>
                      {OWNER_NOTIFICATION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {NOTIFICATION_TYPE_META[t].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {bellItems.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">
                        Nenhuma notificação neste filtro.
                      </p>
                    ) : (
                      bellItems.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleOwnerNotifClick(n)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                            n.read ? 'opacity-70' : 'bg-indigo-50/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                            {!n.read && (
                              <span className="mt-1 h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{n.message}</p>
                          <p className="mt-1 text-[10px] text-slate-400">
                            {formatDateTimeBR(n.createdAt)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      setActiveTab('notificacoes');
                    }}
                    className="w-full py-2.5 text-xs font-semibold text-indigo-700 bg-slate-50 border-t border-slate-200 hover:bg-slate-100"
                  >
                    Ver todas as notificações
                  </button>
                </div>
              )}
            </div>

            {/* Avatar celular/tablet: abre a gaveta com nome/e-mail e Sair */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={`Abrir menu do usuário ${user.name}`}
              aria-expanded={mobileMenuOpen}
              aria-controls="owner-sidebar"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full lg:hidden ${lightFocusRing}`}
            >
              <UserAvatar name={user.name} className="bg-indigo-600 text-white" />
            </button>
            <div className="hidden lg:flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5">
              <Crown className="h-3.5 w-3.5 text-indigo-700" />
              <span className="text-xs font-semibold text-indigo-900">{user.name}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 space-y-6 p-4 lg:p-6">
          {/* Título da seção no celular/tablet (a barra superior mostra a logo) */}
          <h1 className="font-display text-lg font-semibold text-slate-900 lg:hidden">
            {activeTitle}
          </h1>
          {/* TAB 1: DASHBOARD DO NEGÓCIO */}
          {activeTab === 'dashboard' && dashboard && (
            <div className="space-y-6">
              {/* Primary Financial KPIs */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                <KpiCard
                  title="Receita Mensal Recorrente (MRR)"
                  value={formatCurrencyBRL(dashboard.metrics.mrr)}
                  sub={`${dashboard.metrics.activeCompanies + dashboard.metrics.overdueCompanies} empresa(s) pagantes`}
                  icon={TrendingUp}
                  tone="indigo"
                />
                <KpiCard
                  title="A Receber no Mês"
                  value={formatCurrencyBRL(dashboard.metrics.receivableThisMonth)}
                  sub={`Recebido: ${formatCurrencyBRL(dashboard.metrics.receivedThisMonth)}`}
                  icon={DollarSign}
                  tone="blue"
                />
                <KpiCard
                  title="Valor Vencido em Aberto"
                  value={formatCurrencyBRL(dashboard.metrics.overdueTotal)}
                  sub={`${dashboard.metrics.overdueCompanies} empresa(s) inadimplente(s)`}
                  icon={AlertTriangle}
                  tone={dashboard.metrics.overdueTotal > 0 ? 'red' : 'emerald'}
                />
                <KpiCard
                  title="Novos Clientes no Mês"
                  value={String(dashboard.metrics.newClientsThisMonth)}
                  sub={`Total de ${dashboard.metrics.totalCompanies} empresa(s) cliente(s)`}
                  icon={Building2}
                  tone="emerald"
                />
              </div>

              {/* Company status breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <StatusMiniCard label="Total de Clientes" value={dashboard.metrics.totalCompanies} tone="slate" />
                <StatusMiniCard label="Ativas" value={dashboard.metrics.activeCompanies} tone="emerald" />
                <StatusMiniCard label="Em Teste" value={dashboard.metrics.trialCompanies} tone="blue" />
                <StatusMiniCard label="Suspensas" value={dashboard.metrics.suspendedCompanies} tone="amber" />
                <StatusMiniCard label="Inadimplentes" value={dashboard.metrics.overdueCompanies} tone="red" />
              </div>

              {/* 12-month Revenue Chart */}
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Receita dos Últimos 12 Meses
                    </h2>
                    <p className="text-xs text-slate-500">
                      Comparativo mensal entre valor recebido e valor vencido/em aberto
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" /> Recebido
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Vencido
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" /> Previsto
                    </span>
                  </div>
                </div>
                <RevenueBarChart series={dashboard.metrics.revenueSeries} />
              </div>

              {/* Alerts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-red-200 bg-white p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-sm font-semibold text-red-800 flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4" />
                      Empresas Inadimplentes ({dashboard.overdueCompaniesList.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('pagamentos')}
                      className="text-xs font-semibold text-red-700 hover:underline flex items-center gap-1"
                    >
                      Gerenciar faturas <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  {dashboard.overdueCompaniesList.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhuma empresa inadimplente no momento.</p>
                  ) : (
                    <div className="space-y-2">
                      {dashboard.overdueCompaniesList.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-red-100 bg-red-50/50 p-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                            <p className="text-xs text-slate-600">
                              Plano {item.planName} · {item.overdueCount} fatura(s) vencida(s)
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-mono text-sm font-bold text-red-700">
                              {formatCurrencyBRL(item.overdueAmount)}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setInvCompanyFilter(String(item.id));
                                setActiveTab('pagamentos');
                              }}
                              className="text-[11px] font-semibold text-red-700 hover:underline"
                            >
                              Dar baixa
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-blue-200 bg-white p-5">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="font-display text-sm font-semibold text-blue-900 flex items-center gap-1.5">
                      <CalendarClock className="h-4 w-4" />
                      Períodos de Teste Gratuito ({dashboard.expiringTrials.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('empresas')}
                      className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1"
                    >
                      Ver empresas <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  {dashboard.expiringTrials.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhuma empresa em período de teste.</p>
                  ) : (
                    <div className="space-y-2">
                      {dashboard.expiringTrials.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                            <p className="text-xs text-slate-600">
                              Plano {t.planName} · Término: {formatDateBR(t.trialEndsAt)}
                            </p>
                          </div>
                          <span
                            className={`rounded-md border px-2 py-1 text-xs font-semibold ${
                              t.daysLeft <= 5
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}
                          >
                            {t.daysLeft < 0 ? 'Vencido' : `${t.daysLeft} dia(s)`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: EMPRESAS CLIENTES */}
          {activeTab === 'empresas' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={companySearch}
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Buscar por nome, razão social, CNPJ ou cidade..."
                      className="w-full rounded-md border border-slate-300 pl-9 pr-3 py-2 text-sm"
                    />
                  </div>
                  <select
                    value={companyStatusFilter}
                    onChange={(e) => setCompanyStatusFilter(e.target.value)}
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="">Todos os status</option>
                    <option value="ativa">Ativa</option>
                    <option value="em_teste">Em Teste</option>
                    <option value="inadimplente">Inadimplente</option>
                    <option value="suspensa">Suspensa</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={openNewCompanyModal}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  Nova Empresa Cliente
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wide">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Empresa / CNPJ</th>
                        <th className="px-3 py-2.5 font-semibold">Responsável / Contato</th>
                        <th className="px-3 py-2.5 font-semibold">Plano / Valor</th>
                        <th className="px-3 py-2.5 font-semibold">Status</th>
                        <th className="px-3 py-2.5 font-semibold">Vigência</th>
                        <th className="px-2.5 py-2.5 font-semibold text-center">Uso</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCompanies.map((c) => {
                        const st =
                          COMPANY_STATUS_LABELS[c.status || 'ativa'] ||
                          COMPANY_STATUS_LABELS.ativa;
                        return (
                          <tr key={c.id} className="hover:bg-slate-50/70 align-top">
                            <td className="px-3 py-2.5 max-w-[230px]">
                              <p className="font-semibold text-slate-900 text-sm leading-snug">
                                {c.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">{c.razaoSocial}</p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {c.cnpj}
                                {c.city ? ` · ${c.city}/${c.state || ''}` : ''}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 max-w-[190px]">
                              <p className="font-medium text-slate-800 truncate">
                                {c.responsibleName || '—'}
                              </p>
                              <p className="text-[11px] text-slate-500">{c.phone || '—'}</p>
                              <p className="text-[11px] text-slate-500 truncate">{c.email || '—'}</p>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <p className="font-semibold text-slate-900">{c.planName}</p>
                              <p className="font-mono text-[11px] text-slate-600">
                                {formatCurrencyBRL(c.monthlyValue ?? 0)}/mês
                              </p>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${st.color}`}
                              >
                                {st.label}
                              </span>
                              <p className={`mt-1 text-[10px] font-semibold ${c.learningEnabled ? 'text-indigo-700' : 'text-slate-400'}`}>
                                Aprendizado: {c.learningEnabled ? 'ativado' : 'desativado'}
                              </p>
                              {(c.overdueAmount || 0) > 0 && (
                                <p className="mt-1 font-mono text-[10px] font-semibold text-red-600">
                                  {formatCurrencyBRL(c.overdueAmount || 0)} venc.
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-600">
                              <p>Início: {formatDateBR(c.subscriptionStartedAt)}</p>
                              <p>Venc.: {formatDateBR(c.subscriptionExpiresAt)}</p>
                            </td>
                            <td className="px-2.5 py-2.5 text-center whitespace-nowrap text-[11px] text-slate-700">
                              <p className="font-medium">{c.usersCount ?? 0} usu.</p>
                              <p className="text-slate-500">{c.equipmentCount ?? 0} equip.</p>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="flex flex-col items-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleEnterCompany(c)}
                                  className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  Entrar na empresa
                                </button>
                                <details className="text-left">
                                  <summary className="cursor-pointer text-[11px] font-semibold text-indigo-700 hover:underline">Recuperação de acesso</summary>
                                  <div className="mt-1 flex flex-col items-end gap-1">
                                    <button type="button" onClick={() => handleRecovery(c, 'temporary-password')} className="text-[11px] text-slate-700 hover:underline">Senha temporária da conta principal</button>
                                    <button type="button" onClick={() => handleRecovery(c, 'reactivate-main')} className="text-[11px] text-slate-700 hover:underline">Reativar conta principal</button>
                                    <button type="button" onClick={() => handleRecovery(c, 'unlock-company')} className="text-[11px] text-slate-700 hover:underline">Desbloquear empresa</button>
                                    <button type="button" onClick={() => handleRecovery(c, 'restore-permissions')} className="text-[11px] text-slate-700 hover:underline">Restaurar permissões padrão</button>
                                  </div>
                                </details>
                                {c.accessCode && <p className="font-mono text-[10px] text-slate-500">Código: {c.accessCode}</p>}
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    title="Editar empresa"
                                    onClick={() => openEditCompanyModal(c)}
                                    className="rounded-md border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  {c.status !== 'ativa' && (
                                    <button
                                      type="button"
                                      title="Ativar"
                                      onClick={() => changeCompanyStatus(c, 'ativa')}
                                      className="rounded-md border border-emerald-200 bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100"
                                    >
                                      <PlayCircle className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {c.status !== 'suspensa' && c.status !== 'cancelada' && (
                                    <button
                                      type="button"
                                      title="Suspender"
                                      onClick={() => changeCompanyStatus(c, 'suspensa')}
                                      className="rounded-md border border-amber-200 bg-amber-50 p-1 text-amber-700 hover:bg-amber-100"
                                    >
                                      <PauseCircle className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {c.status !== 'cancelada' && (
                                    <button
                                      type="button"
                                      title="Cancelar"
                                      onClick={() => changeCompanyStatus(c, 'cancelada')}
                                      className="rounded-md border border-slate-200 p-1 text-slate-600 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="Excluir logicamente"
                                    onClick={() => deleteCompany(c)}
                                    className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredCompanies.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            Nenhuma empresa encontrada com os filtros informados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PLANOS DE ASSINATURA */}
          {activeTab === 'planos' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Planos Comerciais de Assinatura
                  </h2>
                  <p className="text-xs text-slate-500">
                    Defina preços, limites de usuários/equipamentos e módulos liberados por plano.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openNewPlanModal}
                  className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" /> Novo Plano
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plans.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-lg font-semibold text-slate-900">
                            {p.name}
                          </h3>
                          <p className="mt-1 text-xs text-slate-500">{p.description}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditPlanModal(p)}
                          className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-4 font-mono text-2xl font-bold text-indigo-700">
                        {formatCurrencyBRL(p.monthlyPrice)}
                        <span className="text-xs font-sans font-normal text-slate-500">/mês</span>
                      </p>
                      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-md bg-slate-50 border border-slate-200 p-2">
                          <span className="text-slate-500 block">Máx. usuários</span>
                          <span className="font-bold text-slate-900">{p.maxUsers}</span>
                        </div>
                        <div className="rounded-md bg-slate-50 border border-slate-200 p-2">
                          <span className="text-slate-500 block">Máx. equipamentos</span>
                          <span className="font-bold text-slate-900">{p.maxEquipment}</span>
                        </div>
                      </div>
                      <div className="mt-4">
                        <p className="text-[11px] font-semibold text-slate-600 mb-1.5">
                          Módulos liberados ({p.enabledModules.length}):
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {p.enabledModules.map((m) => (
                            <span
                              key={m}
                              className="rounded bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800"
                            >
                              {MODULE_META.find((mm) => mm.key === m)?.label || m}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: PAGAMENTOS & FATURAS */}
          {activeTab === 'pagamentos' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <KpiCard
                  title="Recebido no Filtro"
                  value={formatCurrencyBRL(invoiceSummary.received)}
                  sub="Pagamentos confirmados"
                  icon={CheckCircle2}
                  tone="emerald"
                />
                <KpiCard
                  title="Pendente / Parcial"
                  value={formatCurrencyBRL(invoiceSummary.pending)}
                  sub="Aguardando quitação"
                  icon={CalendarClock}
                  tone="blue"
                />
                <KpiCard
                  title="Vencido em Aberto"
                  value={formatCurrencyBRL(invoiceSummary.overdue)}
                  sub={`Bloqueio após ${platformSettings.overdueDaysToBlock} dia(s)`}
                  icon={AlertTriangle}
                  tone={invoiceSummary.overdue > 0 ? 'red' : 'emerald'}
                />
              </div>

              {/* Automatic overdue rule config */}
              <form
                onSubmit={savePlatformSettings}
                className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 flex flex-col md:flex-row md:items-end justify-between gap-4"
              >
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-indigo-950 flex items-center gap-1.5">
                    <Settings className="h-4 w-4 text-indigo-700" />
                    Regra Automática de Inadimplência e Bloqueio
                  </h3>
                  <p className="text-xs text-slate-600">
                    Faturas vencidas acima do prazo mudam automaticamente a empresa para{' '}
                    <strong>Inadimplente</strong> e bloqueiam o acesso dos usuários dela. Ao dar
                    baixa no pagamento, o acesso volta automaticamente.
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-3 shrink-0">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Dias p/ bloquear
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={settingsDraft.overdueDaysToBlock}
                      onChange={(e) =>
                        setSettingsDraft((s) => ({
                          ...s,
                          overdueDaysToBlock: Number(e.target.value),
                        }))
                      }
                      className="mt-1 w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Salvar Regra
                  </button>
                </div>
              </form>

              {/* Filters & Next Month generation */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2.5">
                  <select
                    value={invCompanyFilter}
                    onChange={(e) => setInvCompanyFilter(e.target.value)}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="">Todas as empresas</option>
                    {companies.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={invStatusFilter}
                    onChange={(e) => setInvStatusFilter(e.target.value)}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-700"
                  >
                    <option value="">Todos os status</option>
                    <option value="vencida">Vencida</option>
                    <option value="pendente">Pendente</option>
                    <option value="parcial">Parcial</option>
                    <option value="paga">Paga</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                  <input
                    type="month"
                    value={invMonthFilter}
                    onChange={(e) => setInvMonthFilter(e.target.value)}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-700"
                  />
                  {(invCompanyFilter || invStatusFilter || invMonthFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvCompanyFilter('');
                        setInvStatusFilter('');
                        setInvMonthFilter('');
                      }}
                      className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={generateNextMonthInvoices}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Gerar Faturas do Mês Seguinte
                </button>
              </div>

              {/* Invoices table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wide">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Empresa / Plano</th>
                        <th className="px-2.5 py-2.5 font-semibold">Comp.</th>
                        <th className="px-2.5 py-2.5 font-semibold">Venc.</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right">Valor</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right">Pago</th>
                        <th className="px-2.5 py-2.5 font-semibold">Pagamento</th>
                        <th className="px-2.5 py-2.5 font-semibold">Status</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {invoices.map((inv) => {
                        const st =
                          INVOICE_STATUS_LABELS[inv.status as InvoiceStatus] ||
                          INVOICE_STATUS_LABELS.pendente;
                        const canPay = inv.status !== 'paga' && inv.status !== 'cancelada';
                        return (
                          <tr key={inv.id} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2.5 max-w-[200px]">
                              <p className="font-semibold text-slate-900 truncate">
                                {inv.companyName}
                              </p>
                              <p className="text-[11px] text-slate-500">{inv.planName}</p>
                            </td>
                            <td className="px-2.5 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                              {inv.referenceMonth}
                            </td>
                            <td className="px-2.5 py-2.5 whitespace-nowrap text-slate-700">
                              {formatDateBR(inv.dueDate)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {formatCurrencyBRL(inv.amount)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono text-emerald-700 whitespace-nowrap">
                              {formatCurrencyBRL(inv.paidAmount)}
                            </td>
                            <td className="px-2.5 py-2.5 text-slate-600 whitespace-nowrap">
                              {inv.paidAt ? (
                                <div>
                                  <p>{formatDateBR(inv.paidAt)}</p>
                                  {inv.paymentMethod && (
                                    <p className="text-[10px] text-slate-500">
                                      {PAYMENT_METHOD_LABELS[inv.paymentMethod]}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${st.color}`}
                              >
                                {st.label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              {canPay ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openPayModal(inv)}
                                    className="rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    Baixa / Parcial
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => cancelInvoice(inv)}
                                    className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-red-50 hover:text-red-700"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {invoices.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                            Nenhuma fatura encontrada para os filtros selecionados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: NOTIFICAÇÕES DO DONO */}
          {activeTab === 'notificacoes' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <select
                  value={notifTypeFilter}
                  onChange={(e) => setNotifTypeFilter(e.target.value)}
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 max-w-xs"
                >
                  <option value="">Todos os tipos de alerta</option>
                  {OWNER_NOTIFICATION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {NOTIFICATION_TYPE_META[t].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={markAllOwnerNotifsRead}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <CheckCheck className="h-4 w-4" />
                  Marcar todas como lidas
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Nenhuma notificação encontrada.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => handleOwnerNotifClick(n)}
                      className={`p-4 cursor-pointer hover:bg-slate-50 transition-colors flex items-start justify-between gap-4 ${
                        n.severity === 'critical' && !n.read
                          ? 'bg-red-50/50'
                          : !n.read
                            ? 'bg-indigo-50/40'
                            : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {NOTIFICATION_TYPE_META[n.type as NotificationType]?.label || n.type}
                          </span>
                          <h4 className="text-sm font-semibold text-slate-900">{n.title}</h4>
                          {!n.read && (
                            <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {formatDateTimeBR(n.createdAt)}
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 6: AUDITORIA DE ACESSOS */}
          {activeTab === 'auditoria' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyImpersonation}
                    onChange={(e) => setOnlyImpersonation(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Mostrar apenas entradas, saídas e alterações feitas pelo dono em empresas clientes
                </label>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Data/Hora</th>
                        <th className="px-4 py-3 font-semibold">Responsável</th>
                        <th className="px-4 py-3 font-semibold">Ação</th>
                        <th className="px-4 py-3 font-semibold">Descrição</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                            {formatDateTimeBR(l.createdAt)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                            {l.userName}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                l.action === 'impersonation' || l.viaOwnerAccess
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {l.action === 'impersonation'
                                ? 'Acesso do Dono'
                                : l.viaOwnerAccess
                                  ? 'Alteração via Dono'
                                  : l.action}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{l.summary}</td>
                        </tr>
                      ))}
                      {auditLogs.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                            Nenhum evento registrado neste filtro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modal: Nova / Editar Empresa Cliente */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                {editingCompany ? `Editar Empresa — ${editingCompany.name}` : 'Nova Empresa Cliente'}
              </h2>
              <button type="button" onClick={() => setCompanyModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            {createdInviteUrl ? (
              <div className="p-6 space-y-4">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  <p className="font-semibold flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4" />
                    Empresa cadastrada e primeiro administrador criado!
                  </p>
                  <p className="mt-1 text-xs">
                    Como o envio de e-mails foi removido do sistema, compartilhe o link de ativação
                    abaixo diretamente com o administrador da empresa (válido por 72 horas):
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={createdInviteUrl}
                    className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(createdInviteUrl);
                      showToast('Link copiado!');
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatedInviteUrl(null);
                      setCompanyModalOpen(false);
                    }}
                    className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
                  >
                    Concluir
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={saveCompany} className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Razão Social *
                    </label>
                    <input
                      required
                      value={companyForm.razaoSocial}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, razaoSocial: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Nome Fantasia *
                    </label>
                    <input
                      required
                      value={companyForm.name}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, name: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">CNPJ *</label>
                    <input
                      required
                      value={companyForm.cnpj}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, cnpj: e.target.value }))}
                      placeholder="00.000.000/0001-00"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Cidade</label>
                    <input
                      value={companyForm.city}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, city: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">UF</label>
                    <input
                      maxLength={2}
                      value={companyForm.state}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, state: e.target.value.toUpperCase() }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Responsável</label>
                    <input
                      value={companyForm.responsibleName}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, responsibleName: e.target.value }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Telefone</label>
                    <input
                      value={companyForm.phone}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, phone: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">E-mail</label>
                    <input
                      type="email"
                      value={companyForm.email}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, email: e.target.value }))}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Plano</label>
                    <select
                      value={companyForm.planId}
                      onChange={(e) => {
                        const pid = Number(e.target.value);
                        const pl = plans.find((x) => x.id === pid);
                        setCompanyForm((f) => ({
                          ...f,
                          planId: pid,
                          monthlyValue: pl ? pl.monthlyPrice : f.monthlyValue,
                        }));
                      }}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatCurrencyBRL(p.monthlyPrice)}/mês)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Valor Mensal (R$)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={companyForm.monthlyValue}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, monthlyValue: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Dia de Vencimento (1–28)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={28}
                      value={companyForm.billingDueDay}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, billingDueDay: Number(e.target.value) }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Teste Gratuito (dias)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={companyForm.trialDays}
                      onChange={(e) =>
                        setCompanyForm((f) => ({
                          ...f,
                          trialDays: Number(e.target.value),
                          status:
                            !editingCompany && Number(e.target.value) > 0
                              ? 'em_teste'
                              : !editingCompany
                                ? 'ativa'
                                : f.status,
                        }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Status</label>
                    <select
                      value={companyForm.status}
                      onChange={(e) =>
                        setCompanyForm((f) => ({ ...f, status: e.target.value as CompanyStatus }))
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="em_teste">Em Teste</option>
                      <option value="ativa">Ativa</option>
                      <option value="suspensa">Suspensa</option>
                      <option value="inadimplente">Inadimplente</option>
                      <option value="cancelada">Cancelada</option>
                    </select>
                  </div>
                </div>

                {editingCompany && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={companyForm.learningEnabled}
                        onChange={(e) =>
                          setCompanyForm((f) => ({ ...f, learningEnabled: e.target.checked }))
                        }
                        className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 text-indigo-600"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">
                          Aprendizado (risco de falha, causa/solução e intervalo preventivo)
                        </span>
                        <span className="mt-0.5 block text-xs text-slate-600">
                          Desativado por padrão. Só você, dono do sistema, pode ativar por empresa.
                          A empresa não consegue ligar sozinha. As sugestões são estatísticas do
                          histórico dela, sempre com aprovação humana — não é previsão garantida.
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                {!editingCompany && (
                  <div className="border-t border-slate-200 pt-4 space-y-3">
                    <p className="text-xs font-semibold text-indigo-700">
                      Primeiro Usuário Administrador da Empresa Cliente
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Nome do Admin *
                        </label>
                        <input
                          required
                          value={companyForm.adminName}
                          onChange={(e) =>
                            setCompanyForm((f) => ({ ...f, adminName: e.target.value }))
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          E-mail do Admin *
                        </label>
                        <input
                          type="email"
                          required
                          value={companyForm.adminEmail}
                          onChange={(e) =>
                            setCompanyForm((f) => ({ ...f, adminEmail: e.target.value }))
                          }
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Senha inicial (opcional — se vazio, gera link de ativação)
                        </label>
                        <input
                          type="password"
                          minLength={6}
                          value={companyForm.adminPassword}
                          onChange={(e) =>
                            setCompanyForm((f) => ({ ...f, adminPassword: e.target.value }))
                          }
                          placeholder="Mínimo 6 caracteres"
                          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setCompanyModalOpen(false)}
                    className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    {editingCompany ? 'Salvar Alterações' : 'Cadastrar Empresa'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Novo / Editar Plano */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                {editingPlan ? `Editar Plano — ${editingPlan.name}` : 'Novo Plano de Assinatura'}
              </h2>
              <button type="button" onClick={() => setPlanModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={savePlan} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Nome do Plano *</label>
                <input
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Descrição</label>
                <input
                  value={planForm.description}
                  onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Preço (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={planForm.monthlyPrice}
                    onChange={(e) =>
                      setPlanForm((f) => ({ ...f, monthlyPrice: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Máx. Usuários</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.maxUsers}
                    onChange={(e) =>
                      setPlanForm((f) => ({ ...f, maxUsers: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Máx. Equip.</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.maxEquipment}
                    onChange={(e) =>
                      setPlanForm((f) => ({ ...f, maxEquipment: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">Módulos Liberados</p>
                <div className="grid grid-cols-2 gap-2">
                  {MODULE_META.map((m) => (
                    <label
                      key={m.key}
                      className="flex items-center gap-2 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={planForm.enabledModules.includes(m.key)}
                        onChange={() => togglePlanModule(m.key)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      {m.label}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                  Salvar Plano
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Dar Baixa / Pagamento Parcial */}
      {payModalInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Registrar Pagamento
              </h2>
              <button type="button" onClick={() => setPayModalInvoice(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={submitPayment} className="p-5 space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                <p className="font-semibold text-slate-900 text-sm">{payModalInvoice.companyName}</p>
                <p className="text-slate-600">
                  Competência {payModalInvoice.referenceMonth} · Venc.{' '}
                  {formatDateBR(payModalInvoice.dueDate)}
                </p>
                <p className="text-slate-700">
                  Valor total:{' '}
                  <strong className="font-mono">
                    {formatCurrencyBRL(payModalInvoice.amount)}
                  </strong>{' '}
                  · Saldo em aberto:{' '}
                  <strong className="font-mono text-red-700">
                    {formatCurrencyBRL(payModalInvoice.amount - payModalInvoice.paidAmount)}
                  </strong>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Valor recebido (R$)
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    max={payModalInvoice.amount - payModalInvoice.paidAmount}
                    value={payForm.paidAmount}
                    onChange={(e) =>
                      setPayForm((f) => ({ ...f, paidAmount: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Forma</label>
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) =>
                      setPayForm((f) => ({
                        ...f,
                        paymentMethod: e.target.value as PaymentMethod,
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="pix">Pix</option>
                    <option value="boleto">Boleto</option>
                    <option value="cartao">Cartão</option>
                    <option value="transferencia">Transferência</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Data do Pagamento</label>
                <input
                  type="date"
                  required
                  value={payForm.paidAt}
                  onChange={(e) => setPayForm((f) => ({ ...f, paidAt: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Observações</label>
                <input
                  value={payForm.notes}
                  onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Comprovante, transação ou pagamento parcial..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPayModalInvoice(null)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Confirmar Baixa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.kind === 'err'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'indigo' | 'blue' | 'emerald' | 'red';
}) {
  const toneClasses = {
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    red: 'bg-red-50 text-red-700 border-red-200',
  }[tone];

  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500">{title}</p>
        <div className={`rounded-lg border p-2 ${toneClasses}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-2 break-words font-mono text-base font-bold text-slate-900 sm:text-xl">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}

function StatusMiniCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'slate' | 'emerald' | 'blue' | 'amber' | 'red';
}) {
  const color = {
    slate: 'text-slate-900 border-slate-200',
    emerald: 'text-emerald-700 border-emerald-200',
    blue: 'text-blue-700 border-blue-200',
    amber: 'text-amber-700 border-amber-200',
    red: 'text-red-700 border-red-200',
  }[tone];

  return (
    <div className={`rounded-xl border bg-white px-4 py-3 ${color}`}>
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold">{value}</p>
    </div>
  );
}

function RevenueBarChart({ series }: { series: OwnerDashboardData['metrics']['revenueSeries'] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(
    100,
    ...series.map((p) => Math.max(p.expected, p.received + p.overdue)),
  );
  const activePoint =
    hoveredIdx !== null ? series[hoveredIdx] : series[series.length - 1] || null;

  return (
    <div className="space-y-3">
      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-900">
            {hoveredIdx !== null ? `Mês selecionado: ${activePoint.label}` : `Último mês: ${activePoint.label}`}
          </span>
          <div className="flex flex-wrap items-center gap-4 font-mono">
            <span className="text-slate-600">
              Previsto: <strong className="text-slate-900">{formatCurrencyBRL(activePoint.expected)}</strong>
            </span>
            <span className="text-indigo-700">
              Recebido: <strong>{formatCurrencyBRL(activePoint.received)}</strong>
            </span>
            <span className={activePoint.overdue > 0 ? 'text-red-600' : 'text-slate-500'}>
              Vencido: <strong>{formatCurrencyBRL(activePoint.overdue)}</strong>
            </span>
          </div>
        </div>
      )}
      <div className="w-full overflow-x-auto">
        <div className="min-w-[600px] grid grid-cols-12 gap-2 items-end h-52 pt-3 pb-1 px-1">
          {series.map((p, idx) => {
            const receivedPct = Math.round((p.received / maxVal) * 100);
            const overduePct = Math.round((p.overdue / maxVal) * 100);
            const expectedPct = Math.round((p.expected / maxVal) * 100);
            const isHovered = hoveredIdx === idx;
            return (
              <div
                key={p.month}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className={`flex flex-col items-center h-full justify-end rounded-lg px-1 py-1 transition-colors cursor-pointer ${
                  isHovered ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="relative w-full h-40 flex items-end justify-center gap-0.5">
                  <div
                    title={`${p.label} · Previsto: ${formatCurrencyBRL(p.expected)}`}
                    className="w-2.5 bg-slate-200 rounded-t transition-all"
                    style={{ height: `${Math.max(expectedPct > 0 ? 4 : 0, expectedPct)}%` }}
                  />
                  <div
                    title={`${p.label} · Recebido: ${formatCurrencyBRL(p.received)}`}
                    className={`w-3 rounded-t transition-all ${
                      isHovered ? 'bg-indigo-700' : 'bg-indigo-600'
                    }`}
                    style={{ height: `${Math.max(receivedPct > 0 ? 4 : 0, receivedPct)}%` }}
                  />
                  {p.overdue > 0 && (
                    <div
                      title={`${p.label} · Vencido: ${formatCurrencyBRL(p.overdue)}`}
                      className="w-2.5 bg-red-500 rounded-t transition-all"
                      style={{ height: `${Math.max(4, overduePct)}%` }}
                    />
                  )}
                </div>
                <span
                  className={`mt-2 text-[10px] whitespace-nowrap ${
                    isHovered ? 'font-bold text-indigo-700' : 'font-medium text-slate-600'
                  }`}
                >
                  {p.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
