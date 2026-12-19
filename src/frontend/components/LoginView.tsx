import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  Factory,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { ApiError, apiRequest, type BlockedAccountInfo } from '../api.ts';
import { DisponzoLogo } from './DisponzoLogo.tsx';
import {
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
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <div
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
            isOverdue
              ? 'border border-red-200 bg-red-50 text-red-600'
              : isSuspended
                ? 'border border-amber-200 bg-amber-50 text-amber-600'
                : 'border border-slate-300 bg-slate-100 text-slate-600'
          }`}
        >
          {isOverdue ? (
            <AlertTriangle className="h-7 w-7" aria-hidden="true" />
          ) : isSuspended ? (
            <Lock className="h-7 w-7" aria-hidden="true" />
          ) : (
            <Ban className="h-7 w-7" aria-hidden="true" />
          )}
        </div>

        <h1 className="mt-5 font-display text-2xl font-semibold text-slate-900">
          {isOverdue
            ? 'Acesso bloqueado por pendência financeira'
            : isSuspended
              ? 'Acesso temporariamente suspenso'
              : 'Conta empresarial cancelada'}
        </h1>

        {info.companyName && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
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
              Assim que o pagamento for identificado, o acesso de todos os usuários da empresa
              será reativado automaticamente.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onBack}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar
        </button>
      </div>
    </div>
  );
}

const inputClass =
  'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20';
const labelClass = 'block text-sm font-semibold text-slate-800';
const primaryButtonClass =
  'w-full rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2';

function Brand() {
  return (
    <div className="flex flex-col items-center text-center">
      <DisponzoLogo size={56} />
      <span className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900">
        Disponzo
      </span>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      {message}
    </div>
  );
}

function passwordProblem(password: string, confirmPassword: string): string {
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'A senha deve ter no mínimo 8 caracteres, com letras e números.';
  }
  if (password !== confirmPassword) {
    return 'A confirmação de senha não confere.';
  }
  return '';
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
  onBackToHome,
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
  onBackToHome?: () => void;
  onSuccess: (payload: AuthSuccessPayload) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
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
  const [companyCode, setCompanyCode] = useState(() =>
    typeof window === 'undefined' ? '' : window.localStorage.getItem('disponzo-company-code') || '',
  );
  const [companyName, setCompanyName] = useState('');
  const [ownerMode, setOwnerMode] = useState(false);
  const [usePin, setUsePin] = useState(false);
  const [pin, setPin] = useState('');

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
    const problem = passwordProblem(password, confirmPassword);
    setError(problem);
    if (problem) return;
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
    const problem = passwordProblem(password, confirmPassword);
    setError(problem);
    if (problem) return;
    setLoading(true);
    try {
      const res = await apiRequest<AuthSuccessPayload>('/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email: email || adminEmail,
          password,
          syncDemoUsers: demoMode ? syncDemoUsers : false,
        }),
      });
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na configuração inicial.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCompanyCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const code = companyCode.trim().toUpperCase();
    if (!code) { setError('Informe o código da empresa.'); return; }
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; companyName: string }>('/auth/company-code', {
        method: 'POST', body: JSON.stringify({ code }),
      });
      setCompanyCode(code);
      setCompanyName(res.companyName);
      window.localStorage.setItem('disponzo-company-code', code);
    } catch {
      setCompanyName('');
      setError('Código da empresa não encontrado. Confira e tente novamente.');
    } finally { setLoading(false); }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBlockedInfo(null);
    if (!email.trim() || (!usePin && !password) || (usePin && !pin)) {
      setError(usePin ? 'Informe usuário e PIN.' : 'Informe usuário/e-mail e senha.');
      return;
    }
    if (!ownerMode && !companyName) {
      setError('Primeiro confirme o código da empresa.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<AuthSuccessPayload>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          companyCode: ownerMode ? undefined : companyCode.trim().toUpperCase(),
          identifier: email.trim(),
          email: email.trim(),
          ...(usePin ? { pin } : { password }),
        }),
      });
      onSuccess(res);
    } catch (err) {
      if (err instanceof ApiError && err.blockedInfo) setBlockedInfo(err.blockedInfo);
      else setError(err instanceof Error ? err.message : 'Falha ao autenticar.');
    } finally { setLoading(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <Brand />

        {setupToken ? (
          inviteError ? (
            <div className="mt-8 space-y-4">
              <ErrorBox message={inviteError} />
              <button
                type="button"
                onClick={() => onClearSetupToken?.()}
                className={primaryButtonClass}
              >
                Ir para o login
              </button>
            </div>
          ) : !inviteInfo ? (
            <p className="mt-8 text-center text-sm text-slate-600">Validando link de ativação...</p>
          ) : (
            <form onSubmit={handleInviteSetup} className="mt-8 space-y-4">
              <div className="text-center">
                <h1 className="flex items-center justify-center gap-2 font-display text-xl font-semibold text-slate-900">
                  <ShieldCheck className="h-5 w-5 text-blue-600" aria-hidden="true" />
                  Ativar acesso
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  Olá, <strong>{inviteInfo.userName}</strong>. Defina sua senha para acessar a
                  conta de {inviteInfo.companyName} com o e-mail{' '}
                  <span className="font-mono text-[13px]">{inviteInfo.email}</span>.
                </p>
              </div>
              {error && <ErrorBox message={error} />}
              <div>
                <label htmlFor="inv-pass" className={labelClass}>
                  Nova senha
                </label>
                <input
                  id="inv-pass"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Mínimo de 8 caracteres, com letras e números.
                </p>
              </div>
              <div>
                <label htmlFor="inv-pass2" className={labelClass}>
                  Confirmar senha
                </label>
                <input
                  id="inv-pass2"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
              <button type="submit" disabled={loading} className={primaryButtonClass}>
                {loading ? 'Ativando conta...' : 'Definir senha e entrar'}
              </button>
            </form>
          )
        ) : needsAdminSetup ? (
          <form onSubmit={handleBootstrap} className="mt-8 space-y-4">
            <div className="text-center">
              <h1 className="flex items-center justify-center gap-2 font-display text-xl font-semibold text-slate-900">
                <ShieldCheck className="h-5 w-5 text-blue-600" aria-hidden="true" />
                Configuração inicial
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                Defina o nome, o e-mail e a senha da conta administradora para começar.
              </p>
            </div>
            {error && <ErrorBox message={error} />}
            <div>
              <label htmlFor="setup-name" className={labelClass}>
                Nome
              </label>
              <input
                id="setup-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="setup-email" className={labelClass}>
                E-mail
              </label>
              <input
                id="setup-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={adminEmail || 'voce@suaempresa.com.br'}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="setup-pass" className={labelClass}>
                Senha
              </label>
              <input
                id="setup-pass"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
              <p className="mt-1 text-xs text-slate-500">
                Mínimo de 8 caracteres, com letras e números.
              </p>
            </div>
            <div>
              <label htmlFor="setup-pass2" className={labelClass}>
                Confirmar senha
              </label>
              <input
                id="setup-pass2"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
              />
            </div>
            {demoMode && (
              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={syncDemoUsers}
                  onChange={(e) => setSyncDemoUsers(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <span>
                  Usar esta mesma senha nos usuários de demonstração, para facilitar os testes.
                </span>
              </label>
            )}
            <button type="submit" disabled={loading} className={primaryButtonClass}>
              {loading ? 'Configurando...' : 'Salvar senha e entrar'}
            </button>
          </form>
        ) : (
          <div className="mt-8 space-y-4">
            <h1 className="text-center font-display text-xl font-semibold text-slate-900">
              {ownerMode ? 'Acesso do dono do programa' : companyName ? `Entrar — ${companyName}` : 'Entrar na sua empresa'}
            </h1>
            {error && <ErrorBox message={error} />}
            {!ownerMode && !companyName && (
              <form onSubmit={handleCompanyCode} className="space-y-4">
                <div>
                  <label htmlFor="company-code" className={labelClass}>Código da empresa</label>
                  <input id="company-code" type="text" required autoCapitalize="characters" autoComplete="organization"
                    value={companyCode} onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                    placeholder="Ex.: CALCBRASIL" className={inputClass} />
                </div>
                <button type="submit" disabled={loading} className={primaryButtonClass}>
                  {loading ? 'Confirmando...' : 'Continuar'}
                </button>
              </form>
            )}
            {(ownerMode || companyName) && (
              <form onSubmit={handleLogin} className="space-y-4">
                {!ownerMode && (
                  <button type="button" className="text-xs font-medium text-blue-700 hover:underline"
                    onClick={() => { setCompanyName(''); setPassword(''); setPin(''); }}>
                    Trocar de empresa ({companyCode})
                  </button>
                )}
                <div>
                  <label htmlFor="login-email" className={labelClass}>Usuário ou e-mail</label>
                  <input id="login-email" type="text" required autoComplete="username"
                    value={email} onChange={(e) => setEmail(e.target.value)}
                    placeholder={usePin ? 'Ex.: joao.ferreira' : 'voce@suaempresa.com.br'} className={inputClass} />
                </div>
                {usePin ? (
                  <div>
                    <label htmlFor="login-pin" className={labelClass}>PIN rápido</label>
                    <input id="login-pin" type="password" required inputMode="numeric" autoComplete="one-time-code"
                      value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••" className={inputClass} />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="login-pass" className={labelClass}>Senha</label>
                    <input id="login-pass" type="password" required autoComplete="current-password"
                      value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
                  </div>
                )}
                <button type="submit" disabled={loading} className={primaryButtonClass}>
                  {loading ? 'Entrando...' : 'Entrar'}
                </button>
                {!ownerMode && (
                  <button type="button" className="w-full text-center text-xs font-medium text-blue-700 hover:underline"
                    onClick={() => { setUsePin(!usePin); setPassword(''); setPin(''); }}>
                    {usePin ? 'Entrar com senha' : 'Entrar com PIN rápido (tablet compartilhado)'}
                  </button>
                )}
              </form>
            )}
            <button type="button" className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline"
              onClick={() => { setOwnerMode(!ownerMode); setUsePin(false); setError(''); }}>
              {ownerMode ? 'Sou funcionário de uma empresa' : 'Sou o dono do programa'}
            </button>
            {demoMode && demoAccounts.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Acesso rápido — demonstração</p>
                <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {demoAccounts.map((acc) => (
                    <button key={acc.email} type="button"
                      onClick={() => {
                        setEmail(acc.email);
                        if (acc.isSuperAdmin) { setOwnerMode(true); }
                        else {
                          setOwnerMode(false);
                          const code = acc.companyId === 1 ? 'CALCBRASIL' : acc.companyId === 2 ? 'COUROSUL' : 'METALNOVA';
                          setCompanyCode(code); setCompanyName(acc.companyName || code);
                        }
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition-colors hover:border-blue-200 hover:bg-blue-50/50 focus:outline-none focus:ring-2 focus:ring-blue-600">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-800">{acc.profileName}{acc.companyName ? ` · ${acc.companyName}` : ''}</span>
                        <span className="block truncate font-mono text-[11px] text-slate-500">{acc.email}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-500">PIN demo do técnico João: 4826 (usuário joao.ferreira, código CALCBRASIL).</p>
              </div>
            )}
          </div>
        )}

        {onBackToHome && !setupToken && (
          <button
            type="button"
            onClick={onBackToHome}
            className="mt-6 inline-flex w-full items-center justify-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar à página inicial
          </button>
        )}
      </div>
    </div>
  );
}
