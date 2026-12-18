import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  Crown,
  Factory,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { ApiError, apiRequest, type BlockedAccountInfo } from '../api.ts';
import {
  COMPANY_STATUS_LABELS,
  formatCurrencyBRL,
  type AuthUser,
  type CompanySettings,
  type CompanyStatus,
  type Profile,
} from '../types.ts';

interface AuthSuccessPayload {
  token: string;
  user: AuthUser;
  company?: CompanySettings | null;
  profile: Profile;
  effectiveProfile: Profile;
  profiles: Profile[];
}

export interface DemoAccountItem {
  email: string;
  name: string;
  profileName: string;
  profileSlug: string;
  companyId?: number;
  companyName?: string;
  companyStatus?: CompanyStatus | 'plataforma';
  isSuperAdmin?: boolean;
}

export function BlockedAccessScreen({
  info,
  onBack,
}: {
  info: BlockedAccountInfo;
  onBack: () => void;
}) {
  const isOverdue = info.blockedReason === 'inadimplente';
  const isSuspended = info.blockedReason === 'suspensa';

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-8 shadow-sm text-center">
        <div
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
            isOverdue
              ? 'bg-red-50 text-red-600 border border-red-200'
              : isSuspended
                ? 'bg-amber-50 text-amber-600 border border-amber-200'
                : 'bg-slate-100 text-slate-600 border border-slate-300'
          }`}
        >
          {isOverdue ? (
            <AlertTriangle className="h-7 w-7" />
          ) : isSuspended ? (
            <Lock className="h-7 w-7" />
          ) : (
            <Ban className="h-7 w-7" />
          )}
        </div>

        <h1 className="mt-5 font-display text-2xl font-semibold text-slate-900">
          {isOverdue
            ? 'Acesso Bloqueado por Pendência Financeira'
            : isSuspended
              ? 'Acesso Temporariamente Suspenso'
              : 'Conta Empresarial Cancelada'}
        </h1>

        {info.companyName && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
            <Building2 className="h-3.5 w-3.5" />
            {info.companyName}
          </p>
        )}

        <p className="mt-4 text-sm leading-relaxed text-slate-600">{info.message}</p>

        {isOverdue && (info.overdueAmount || 0) > 0 && (
          <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-left">
            <div className="flex items-center justify-between text-xs font-medium text-red-700">
              <span>Saldo em atraso ({info.overdueCount || 1} fatura(s))</span>
              <span className="font-mono text-base font-bold text-red-800">
                {formatCurrencyBRL(info.overdueAmount || 0)}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-red-700/90">
              Assim que o pagamento for identificado e baixado pela administração do ManutPro, o
              acesso de todos os usuários da empresa será reativado automaticamente.
            </p>
          </div>
        )}

        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar ao Login
          </button>
        </div>
      </div>
    </div>
  );
}

export function LoginView({
  needsAdminSetup,
  adminEmail,
  demoAccounts,
  demoMode = false,
  setupToken,
  externalBlockedInfo,
  onClearExternalBlocked,
  onClearSetupToken,
  onSuccess,
}: {
  needsAdminSetup: boolean;
  adminEmail: string;
  demoAccounts: DemoAccountItem[];
  demoMode?: boolean;
  setupToken?: string;
  externalBlockedInfo?: BlockedAccountInfo | null;
  onClearExternalBlocked?: () => void;
  onClearSetupToken?: () => void;
  onSuccess: (payload: AuthSuccessPayload) => void;
}) {
  const [name, setName] = useState('Rafael Almeida');
  const [email, setEmail] = useState(adminEmail || 'dono@manutpro.com.br');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [syncDemoUsers, setSyncDemoUsers] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [blockedInfo, setBlockedInfo] = useState<BlockedAccountInfo | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    userName: string;
    companyName: string;
  } | null>(null);
  const [inviteError, setInviteError] = useState('');

  useEffect(() => {
    if (adminEmail && !setupToken) {
      setEmail((prev) => prev || adminEmail);
    }
  }, [adminEmail, setupToken]);

  useEffect(() => {
    if (!setupToken) return;
    setInviteError('');
    apiRequest<{ email: string; userName: string; companyName: string }>(
      `/auth/validate-invite?token=${encodeURIComponent(setupToken)}`,
    )
      .then((info) => {
        setInviteInfo(info);
        setEmail(info.email);
      })
      .catch((err) => {
        setInviteInfo(null);
        setInviteError(
          err instanceof Error ? err.message : 'Link de ativação inválido ou expirado.',
        );
      });
  }, [setupToken]);

  const activeBlocked = externalBlockedInfo || blockedInfo;
  if (activeBlocked) {
    return (
      <BlockedAccessScreen
        info={activeBlocked}
        onBack={() => {
          setBlockedInfo(null);
          onClearExternalBlocked?.();
        }}
      />
    );
  }

  async function handleInviteSetup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('A confirmação de senha não confere.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthSuccessPayload>('/auth/setup-password', {
        method: 'POST',
        body: JSON.stringify({ token: setupToken, password }),
      });
      onClearSetupToken?.();
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao ativar acesso.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('A confirmação de senha não confere.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthSuccessPayload>('/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, syncDemoUsers }),
      });
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na configuração inicial.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBlockedInfo(null);
    if (!email.trim() || !password) {
      setError('Informe e-mail e senha para continuar.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthSuccessPayload>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onSuccess(res);
    } catch (err) {
      if (err instanceof ApiError && err.blockedInfo) {
        setBlockedInfo(err.blockedInfo);
      } else {
        setError(err instanceof Error ? err.message : 'Falha ao autenticar.');
      }
    } finally {
      setLoading(false);
    }
  }

  // Agrupar contas de demonstração entre Dono e Empresas Clientes
  const ownerAccounts = demoAccounts.filter((a) => a.isSuperAdmin || a.companyId === 0);
  const companyGroupsMap = new Map<
    string,
    { companyId: number; companyName: string; status: CompanyStatus; accounts: DemoAccountItem[] }
  >();
  for (const acc of demoAccounts) {
    if (acc.isSuperAdmin || acc.companyId === 0) continue;
    const key = String(acc.companyId ?? acc.companyName ?? 'cliente');
    if (!companyGroupsMap.has(key)) {
      companyGroupsMap.set(key, {
        companyId: acc.companyId ?? 0,
        companyName: acc.companyName || 'Empresa Cliente',
        status: (acc.companyStatus && acc.companyStatus !== 'plataforma'
          ? acc.companyStatus
          : 'ativa') as CompanyStatus,
        accounts: [],
      });
    }
    companyGroupsMap.get(key)!.accounts.push(acc);
  }
  const companyGroups = Array.from(companyGroupsMap.values()).sort(
    (a, b) => a.companyId - b.companyId,
  );

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-12 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="md:col-span-5 bg-slate-900 p-8 text-white flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 text-blue-400">
              <Factory className="h-7 w-7" />
              <span className="font-display text-xl font-bold tracking-tight text-white">
                ManutPro ERP
              </span>
            </div>
            <h1 className="mt-6 font-display text-2xl font-semibold leading-snug text-white">
              Plataforma SaaS de Manutenção Industrial
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Ambientes totalmente separados entre o Painel do Dono (gestão de clientes, planos e
              faturamento) e o ERP exclusivo de cada fábrica cliente.
            </p>
          </div>

          <div className="mt-8 space-y-3 border-t border-slate-800 pt-5">
            <div className="rounded-lg border border-slate-800 bg-slate-800/50 p-3">
              <p className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                <Crown className="h-3.5 w-3.5" /> Ambiente 1 · Painel do Dono
              </p>
              <p className="mt-1 text-xs text-slate-400">
                MRR, faturas mensais, inadimplência automática, planos e acesso auditado às empresas.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-800/50 p-3">
              <p className="text-xs font-semibold text-blue-300 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" /> Ambiente 2 · ERP do Cliente
              </p>
              <p className="mt-1 text-xs text-slate-400">
                3 empresas isoladas: Calçados Brasil (ativa), CouroSul (em teste) e MetalNova
                (inadimplente).
              </p>
            </div>
          </div>
        </div>

        <div className="md:col-span-7 p-6 sm:p-8 max-h-[92vh] overflow-y-auto">
          {setupToken ? (
            inviteError ? (
              <div className="space-y-4">
                <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {inviteError}
                </div>
                <button
                  type="button"
                  onClick={() => onClearSetupToken?.()}
                  className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Ir para Login
                </button>
              </div>
            ) : !inviteInfo ? (
              <p className="text-sm text-slate-600">Validando link de ativação...</p>
            ) : (
              <form onSubmit={handleInviteSetup} className="space-y-4">
                <div className="flex items-center gap-2 text-blue-700">
                  <ShieldCheck className="h-5 w-5" />
                  <h2 className="font-display text-xl font-semibold text-slate-900">
                    Ativar Acesso — {inviteInfo.companyName}
                  </h2>
                </div>
                <p className="text-sm text-slate-600">
                  Olá <strong>{inviteInfo.userName}</strong>! Defina sua senha inicial para acessar
                  o ManutPro ERP com o e-mail <span className="font-mono">{inviteInfo.email}</span>.
                </p>
                {error && (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {error}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="inv-pass" className="block text-xs font-semibold text-slate-700">
                      Nova Senha (mín. 8 caracteres, com letras e números)
                    </label>
                    <input
                      id="inv-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="inv-pass2" className="block text-xs font-semibold text-slate-700">
                      Confirmar Senha
                    </label>
                    <input
                      id="inv-pass2"
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? 'Ativando conta...' : 'Definir Senha e Entrar'}
                </button>
              </form>
            )
          ) : needsAdminSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-700">
                <ShieldCheck className="h-5 w-5" />
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  Primeiro Acesso — Senha do Dono do Sistema
                </h2>
              </div>
              <p className="text-sm text-slate-600">
                Configure a senha principal da plataforma para acessar o Painel do Dono e gerenciar
                as empresas clientes.
              </p>

              {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="setup-name" className="block text-xs font-semibold text-slate-700">
                  Nome do Dono do Sistema
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div>
                <label htmlFor="setup-email" className="block text-xs font-semibold text-slate-700">
                  E-mail Principal
                </label>
                <input
                  id="setup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="setup-pass" className="block text-xs font-semibold text-slate-700">
                    Senha (mín. 8 caracteres, com letras e números)
                  </label>
                  <input
                    id="setup-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Defina sua senha"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="setup-pass2" className="block text-xs font-semibold text-slate-700">
                    Confirmar Senha
                  </label>
                  <input
                    id="setup-pass2"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repita a senha"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>
              </div>

              {demoMode && (<label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncDemoUsers}
                  onChange={(e) => setSyncDemoUsers(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600"
                />
                <span>
                  Aplicar esta mesma senha inicial aos usuários de demonstração das 3 empresas
                  clientes (Calçados Brasil, CouroSul Componentes e MetalNova Estamparia) para
                  facilitar os testes.
                </span>
              </label>)}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                {loading ? 'Configurando plataforma...' : 'Salvar Senha e Entrar no Painel do Dono'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="flex items-center gap-2 text-slate-900">
                <KeyRound className="h-5 w-5 text-blue-600" />
                <h2 className="font-display text-xl font-semibold">Entrar no ManutPro ERP</h2>
              </div>
              <p className="text-sm text-slate-600">
                Uma única tela de login: o dono entra no Painel do Dono e os usuários de clientes
                entram diretamente no ERP da própria empresa.
              </p>

              {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
                <div>
                  <label htmlFor="login-pass" className="block text-xs font-semibold text-slate-700">
                    Senha
                  </label>
                  <input
                    id="login-pass"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {loading ? 'Validando credenciais...' : 'Entrar'}
              </button>

              {demoAccounts.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <p className="text-xs font-semibold text-slate-600">
                    Contas de acesso rápido (clique para preencher o e-mail):
                  </p>

                  {ownerAccounts.length > 0 && (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2.5">
                      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-700">
                        <Crown className="h-3.5 w-3.5" />
                        Painel do Dono do Programa
                      </p>
                      <div className="grid grid-cols-1 gap-1.5">
                        {ownerAccounts.map((acc) => (
                          <button
                            key={acc.email}
                            type="button"
                            onClick={() => setEmail(acc.email)}
                            className="text-left rounded-md border border-indigo-200 bg-white px-2.5 py-1.5 text-xs hover:bg-indigo-50 transition-colors flex items-center justify-between gap-2"
                          >
                            <span className="font-semibold text-indigo-950 truncate">
                              {acc.profileName} · {acc.name}
                            </span>
                            <span className="text-indigo-700 font-mono text-[11px] shrink-0">
                              {acc.email}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {companyGroups.map((group) => {
                    const st = COMPANY_STATUS_LABELS[group.status] || COMPANY_STATUS_LABELS.ativa;
                    return (
                      <div
                        key={group.companyId}
                        className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5"
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                            <Building2 className="h-3.5 w-3.5 text-slate-500" />
                            {group.companyName}
                          </span>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${st.color}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {group.accounts.map((acc) => (
                            <button
                              key={acc.email}
                              type="button"
                              onClick={() => setEmail(acc.email)}
                              className="text-left rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs hover:bg-blue-50/50 hover:border-blue-200 transition-colors"
                            >
                              <span className="font-semibold text-slate-800 block truncate">
                                {acc.profileName}
                              </span>
                              <span className="text-slate-500 font-mono text-[11px] truncate block">
                                {acc.email}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
