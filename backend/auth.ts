import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { ModuleKey, Profile, ProfileSlug, User } from './types.ts';
import { isDemoMode, isProduction } from './config.ts';
import { effectiveFeatures } from './features.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured) return configured;
  if (isProduction()) {
    throw new Error('SESSION_SECRET obrigatória em produção (mínimo de 32 caracteres).');
  }
  return EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export interface SessionPayload {
  userId: number;
  email: string;
  profileSlug: ProfileSlug;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 horas
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthContext {
  user: User;
  profile: Profile;
  effectiveProfile: Profile;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
}

export function createAuthMiddleware(
  getUserById: (id: number) => User | undefined,
  getProfileById: (id: number) => Profile | undefined,
  getProfileBySlug: (slug: ProfileSlug) => Profile | undefined,
  getCompanyStatus?: (companyId: number) => string | undefined,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Token de acesso inválido ou expirado.' });
      return;
    }

    const user = getUserById(payload.userId);
    if (!user || user.deletedAt || !user.active) {
      res.status(401).json({ error: 'Usuário inativo ou não encontrado.' });
      return;
    }
    // Conta demo nunca entra fora de DEMO_MODE, mesmo com token antigo.
    if (user.isDemo && !user.isSuperAdmin && !isDemoMode()) {
      res.status(401).json({ error: 'Sessão expirada ou não autenticada.' });
      return;
    }
    // Senha temporária: só libera ver a própria sessão e trocar a senha.
    if (user.mustChangePassword && !['/auth/me', '/auth/change-password'].includes(req.path)) {
      res.status(403).json({
        error: 'Troque a senha temporária para continuar.',
        mustChangePassword: true,
      });
      return;
    }

    if (getCompanyStatus && !user.isSuperAdmin) {
      const status = getCompanyStatus(user.companyId);
      if (status === 'suspensa' || status === 'cancelada' || status === 'inadimplente') {
        const message =
          status === 'inadimplente'
            ? 'Acesso bloqueado por pendência financeira. Regularize a fatura em aberto para liberar o sistema.'
            : status === 'suspensa'
              ? 'Acesso bloqueado: assinatura da empresa está suspensa. Contate o suporte.'
              : 'Acesso bloqueado: conta da empresa cancelada.';
        res.status(403).json({
          error: message,
          blockedReason: status,
        });
        return;
      }
    }

    const profile = getProfileById(user.profileId);
    if (!profile) {
      res.status(403).json({ error: 'Perfil de acesso inválido.' });
      return;
    }

    let effectiveProfile = profile;
    const simSlug = req.headers['x-simulate-profile'] as ProfileSlug | undefined;
    if (simSlug && (profile.slug === 'admin' || profile.slug === 'super_admin' || user.isSuperAdmin)) {
      const sim = getProfileBySlug(simSlug);
      if (sim && (sim.slug !== 'super_admin' || user.isSuperAdmin)) {
        effectiveProfile = sim;
      }
    }

    req.auth = { user, profile, effectiveProfile };
    next();
  };
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.auth?.user.isSuperAdmin && req.auth?.profile.slug !== 'super_admin') {
    res.status(403).json({
      error: 'Acesso restrito ao Dono do Sistema (Super Administrador).',
    });
    return;
  }
  next();
}

export function requirePermission(
  moduleKey: ModuleKey,
  action: 'view' | 'create' | 'edit' | 'delete' | 'approve',
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const perm = req.auth?.effectiveProfile.permissions[moduleKey];
    if (!perm || !perm[action]) {
      res.status(403).json({
        error: `Permissão negada: seu perfil (${req.auth?.effectiveProfile.name}) não possui acesso para esta ação no módulo ${moduleKey}.`,
      });
      return;
    }
    next();
  };
}

export function sanitizeUser(user: User, profile?: Profile) {
  return {
    id: user.id,
    companyId: user.companyId ?? 0,
    profileId: user.profileId,
    profileSlug: profile?.slug,
    profileName: profile?.name,
    isSuperAdmin: Boolean(user.isSuperAdmin),
    name: user.name,
    email: user.email,
    username: user.username || user.email.split('@')[0],
    department: user.department,
    active: user.active,
    mustChangePassword: Boolean(user.mustChangePassword),
    hasPin: Boolean(user.pinHash),
    unitIds: Array.isArray(user.unitIds) ? user.unitIds : [],
    // Features efetivas (base do perfil + ajuste individual); nunca expõe hashes.
    features: profile ? effectiveFeatures(user, profile) : undefined,
    notificationPreferences: user.notificationPreferences,
    createdAt: user.createdAt,
  };
}
