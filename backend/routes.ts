import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import {
  createAuthMiddleware,
  hashPassword,
  requirePermission,
  requireSuperAdmin,
  sanitizeUser,
  signSessionToken,
  verifyPassword,
  type AuthedRequest,
} from './auth.ts';
import {
  calculateAbcClassification,
  calculateReliabilityMetrics,
  calculateWorkOrderCost,
  round2,
  validateWorkOrderCompletion,
} from './calculations.ts';
import { appendAudit, flushDb, getDb, nextId, saveDb } from './db.ts';
import { dateOnlyInSaoPaulo, isDemoMode, nowInSaoPaulo, validateStrongPassword } from './config.ts';
import {
  applyInvoicePayment,
  computeOwnerBusinessMetrics,
  ensureInvoiceForMonth,
  getNextMonthRef,
  syncInvoicesAndOverdueStatus,
} from './billing.ts';
import {
  ALL_NOTIFICATION_TYPES,
  OWNER_NOTIFICATION_TYPES,
  addNotificationIfUnique,
  canUserReceiveNotification,
  defaultNotificationPreferences,
  emitCertificationNotification,
  emitLowStockNotification,
  emitServiceRequestCreatedNotification,
  emitWorkOrderEventNotifications,
  formatNotificationForUser,
  getEffectivePreferences,
  syncAutomaticNotifications,
} from './notifications.ts';
import {
  buildMergePairKey,
  combinePreventiveChecklists,
  combinePreventiveParts,
  computeNextExecutions,
  computeRescheduledDate,
  detectUpcomingMergeGroups,
  FREQUENCY_KIND_LABELS,
  inferFrequencyKind,
  sanitizeHexColor,
  sanitizeHttpUrl,
} from './planning.ts';
import {
  FEATURE_CATALOG,
  FAILURE_CODES,
  OPERATOR_BLOCKS,
  baseFeaturesForProfile,
  effectiveFeatures,
  executionHours,
  hasFeature,
  normalizeCompanyCode,
} from './features.ts';
import {
  analyzePreventiveIntervals,
  applyApprovedInterval,
  buildPendingSuggestions,
  computeFailureRisks,
  isLearningEnabled,
  suggestCauseSolution,
} from './learning.ts';
import { API_SCOPES, WEBHOOK_EVENTS, createApiKeyValue, createWebhookSecret, deliverWebhook, emitWebhook, hashSecret, timingSafeEqualText, validWebhookUrl } from './integrations.ts';
import { buildReliabilityPanel } from './reliabilityPanel.ts';
import { publicStudyOverview } from './publicDatasets.ts';
import type {
  Asset,
  Company,
  CompanyStatus,
  DatabaseState,
  FeatureKey,
  EquipmentType,
  FailureAnalysis,
  InvoiceStatus,
  ModuleKey,
  ModulePermission,
  NotificationType,
  Part,
  PaymentMethod,
  PaymentStatus,
  PlannedPartItem,
  PreventivePlan,
  ProfileSlug,
  PurchaseStatus,
  RequestStatus,
  ServiceRequest,
  SubscriptionPlan,
  SubscriptionPlanSlug,
  User,
  UserNotificationPreferences,
  WorkOrder,
  WorkOrderStatus,
  ApiScope,
  WebhookEvent,
} from './types.ts';

// Login rate limit: 5 failures per e-mail lock further attempts for 15 minutes.
const loginFailures = new Map<string, { count: number; lockedUntil: number }>();
export function resetLoginRateLimitForTests(): void { loginFailures.clear(); }
function loginLockedFor(email: string): number {
  const entry = loginFailures.get(email);
  if (!entry) return 0;
  const remaining = entry.lockedUntil - Date.now();
  if (remaining <= 0 && entry.lockedUntil > 0) { loginFailures.delete(email); return 0; }
  return remaining;
}
const companyCodeAttempts = new Map<string, { count: number; windowStart: number }>();
function companyCodeRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = companyCodeAttempts.get(ip);
  if (!entry || now - entry.windowStart > 60000) {
    companyCodeAttempts.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > 30;
}
function recordLoginFailure(email: string): void {
  const entry = loginFailures.get(email) ?? { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= 5) entry.lockedUntil = Date.now() + 15 * 60 * 1000;
  loginFailures.set(email, entry);
}

function getAppUrl(req: express.Request): string {
  if (process.env.APP_URL?.trim()) return process.env.APP_URL.trim().replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function getTenantId(req: AuthedRequest): number {
  const user = req.auth!.user;
  if (user.isSuperAdmin) {
    const hdr = req.headers['x-company-id'];
    if (hdr !== undefined && hdr !== '') {
      const parsed = Number(hdr);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }
  return user.companyId ?? 0;
}

function getOverdueSummary(db: DatabaseState, companyId: number) {
  const overdue = db.invoices.filter(
    (inv) =>
      !inv.deletedAt &&
      inv.companyId === companyId &&
      inv.status !== 'paga' &&
      inv.status !== 'cancelada' &&
      inv.dueDate < dateOnlyInSaoPaulo(),
  );
  const amount = round2(overdue.reduce((sum, i) => sum + Math.max(0, i.amount - i.paidAmount), 0));
  return { count: overdue.length, amount };
}

function sanitizeCompanyForClient(company: Company, db: DatabaseState) {
  const plan = db.subscriptionPlans.find((p) => p.id === company.planId);
  return {
    ...company,
    plan: plan || null,
    enabledModules: plan?.enabledModules || [],
    maxUsers: plan?.maxUsers ?? 100,
    maxEquipment: plan?.maxEquipment ?? 500,
  };
}

function hashInviteToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getVisibleNotifications(
  db: DatabaseState,
  auth: NonNullable<AuthedRequest['auth']>,
  activeCompanyId: number,
) {
  const simulatedRole =
    auth.effectiveProfile.slug !== auth.profile.slug
      ? auth.effectiveProfile.slug
      : null;

  return db.notifications
    .filter((n) =>
      canUserReceiveNotification(n, auth.user, auth.effectiveProfile.slug, {
        simulatedRole,
        activeCompanyId,
        referenceDate: nowInSaoPaulo(),
      }),
    )
    .sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
    )
    .map((n) => formatNotificationForUser(n, auth.user.id));
}

function getOwnerNotifications(db: DatabaseState, userId: number) {
  return db.notifications
    .filter(
      (n) =>
        n.companyId === 0 ||
        n.superAdminOnly === true ||
        OWNER_NOTIFICATION_TYPES.includes(n.type),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    .map((n) => formatNotificationForUser(n, userId));
}

function getActiveAssets(db: DatabaseState, companyId?: number) {
  return db.assets.filter(
    (a) => !a.deletedAt && (companyId === undefined || a.companyId === companyId),
  );
}

function getActiveOrders(db: DatabaseState, companyId?: number) {
  return db.workOrders.filter(
    (w) => !w.deletedAt && (companyId === undefined || w.companyId === companyId),
  );
}

function getActiveParts(db: DatabaseState, companyId?: number) {
  return db.parts.filter(
    (p) => !p.deletedAt && (companyId === undefined || p.companyId === companyId),
  );
}

function recalculateOrder(db: DatabaseState, wo: WorkOrder) {
  const labor = db.workOrderLaborLogs.filter((l) => l.workOrderId === wo.id);
  const moves = db.stockMovements.filter((m) => m.workOrderId === wo.id);
  const summary = calculateWorkOrderCost(labor, moves, wo.thirdPartyCost);
  wo.laborCost = summary.laborCost;
  wo.partsCost = summary.partsCost;
  wo.thirdPartyCost = summary.thirdPartyCost;
  wo.totalCost = summary.totalCost;
  // Apontamento manual nao substitui o cronometro: com execucao registrada,
  // actualHours e o tempo liquido (descontadas as pausas).
  wo.actualHours = wo.executionStartedAt ? executionHours(wo) : summary.actualHours;
}

function syncAbcClasses(db: DatabaseState) {
  const classes = calculateAbcClassification(db.parts, db.stockMovements);
  for (const item of classes) {
    const p = db.parts.find((part) => part.id === item.partId);
    if (p) p.abcClass = item.abcClass;
  }
}


// ===========================================================================
// Disponzo — helpers de enforcement (features individuais, tenant, autor)
// Autor de qualquer alteracao e SEMPRE o usuario logado; campos de autor
// vindos do cliente (author/changedBy/byName...) sao ignorados nas rotas.
// ===========================================================================
function profileOf(db: DatabaseState, user: User) {
  return db.profiles.find((p) => p.id === user.profileId);
}
function featuresOf(db: DatabaseState, user: User) {
  const profile = profileOf(db, user);
  return profile ? effectiveFeatures(user, profile) : ({} as Record<FeatureKey, boolean>);
}
function userHasFeature(db: DatabaseState, user: User, key: FeatureKey): boolean {
  const profile = profileOf(db, user);
  return profile ? hasFeature(user, profile, key) : false;
}
function isOwnerReq(req: AuthedRequest): boolean {
  return Boolean(req.auth?.user.isSuperAdmin || req.auth?.profile.slug === 'super_admin');
}
/** Middleware de feature individual. Dono passa (features efetivas = tudo). */
function requireFeature(key: FeatureKey) {
  return (req: AuthedRequest, res: express.Response, next: express.NextFunction): void => {
    if (!req.auth) { res.status(401).json({ error: 'Sessão expirada ou não autenticada.' }); return; }
    if (!userHasFeature(getDb(), req.auth.user, key)) {
      res.status(403).json({ error: 'Permissão negada: seu acesso individual não inclui esta função.', feature: key });
      return;
    }
    next();
  };
}
/** Empresa do tenant; dono so entra via x-company-id (enter-company). */
function tenantCompany(db: DatabaseState, req: AuthedRequest): Company | undefined {
  const companyId = getTenantId(req);
  if (companyId <= 0) return undefined;
  return db.companies.find((c) => c.id === companyId && !c.deletedAt);
}
function requireTenant(req: AuthedRequest, res: express.Response): Company | null {
  const company = tenantCompany(getDb(), req);
  if (!company) {
    res.status(400).json({
      error: isOwnerReq(req)
        ? 'Entre em uma empresa cliente para acessar este recurso.'
        : 'Empresa não encontrada.',
    });
    return null;
  }
  return company;
}
function auditAs(req: AuthedRequest, entity: string, recordId: number,
  action: 'create' | 'update' | 'delete' | 'status' | 'auth' | 'impersonation',
  summary: string, before: unknown = null, after: unknown = null): void {
  const tenantId = getTenantId(req);
  appendAudit(req.auth!.user, entity, recordId, action,
    isOwnerReq(req) && tenantId > 0 ? `${summary} (via acesso do dono do sistema)` : summary,
    before, after, tenantId > 0 ? tenantId : (req.auth!.user.companyId ?? 0),
    isOwnerReq(req) && tenantId > 0);
}
/** Notificacao SOMENTE interna (sem e-mail). */
function notifyInternal(db: DatabaseState, input: {
  companyId: number; type: NotificationType; severity?: 'info' | 'warning' | 'critical';
  title: string; message: string; moduleLink?: string; targetEntityId?: number | null;
  assetId?: number | null; targetUserIds?: number[]; targetRoles?: ProfileSlug[];
}): void {
  const asset = input.assetId ? db.assets.find((a) => a.id === input.assetId) : undefined;
  db.notifications.unshift({
    id: nextId(db.notifications),
    companyId: input.companyId,
    type: input.type,
    severity: input.severity ?? 'info',
    title: input.title,
    message: input.message,
    moduleLink: input.moduleLink ?? 'ordens_servico',
    targetEntityId: input.targetEntityId ?? null,
    assetId: input.assetId ?? null,
    assetTag: asset?.tag ?? null,
    assetName: asset?.name ?? null,
    targetUserIds: input.targetUserIds ?? [],
    targetRoles: input.targetRoles ?? [],
    readByUserIds: [],
    createdAt: new Date().toISOString(),
  });
}
function technicianOfUser(db: DatabaseState, user: User, companyId: number) {
  return db.technicians.find((t) => !t.deletedAt && t.companyId === companyId && t.userId === user.id);
}
function responsibleNameOf(db: DatabaseState, wo: WorkOrder): string {
  if (wo.executedByName && wo.status !== 'programada' && wo.status !== 'aberta') return wo.executedByName;
  const tech = db.technicians.find((t) => t.id === wo.responsibleId && t.companyId === wo.companyId);
  if (tech) return tech.name;
  const user = db.users.find((u) => u.id === wo.responsibleId && u.companyId === wo.companyId);
  return user?.name || 'Não atribuído';
}
function isResponsibleFor(db: DatabaseState, user: User, wo: WorkOrder): boolean {
  if (wo.responsibleId == null) return false;
  if (wo.responsibleId === user.id) return true;
  const tech = technicianOfUser(db, user, wo.companyId ?? 0);
  return Boolean(tech && tech.id === wo.responsibleId);
}
/**
 * Quem pode executar/checklist/parecer: mecanico (perfil tecnico + feature)
 * que assumiu a OS, ou o dono como excecao auditada. Ninguem mais.
 */
function canActOnExecution(db: DatabaseState, req: AuthedRequest, wo: WorkOrder, feature: FeatureKey): boolean {
  if (isOwnerReq(req)) return true;
  const { user, profile } = req.auth!;
  if (profile.slug !== 'tecnico' || !userHasFeature(db, user, feature)) return false;
  if (wo.executedByUserId != null) return wo.executedByUserId === user.id;
  return isResponsibleFor(db, user, wo);
}
function enrichWorkOrder(db: DatabaseState, wo: WorkOrder) {
  const asset = db.assets.find((a) => a.id === wo.assetId && a.companyId === wo.companyId);
  const checklist = db.workOrderChecklistItems
    .filter((c) => c.workOrderId === wo.id && (c.companyId === undefined || c.companyId === wo.companyId))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const laborLogs = db.workOrderLaborLogs
    .filter((l) => l.workOrderId === wo.id)
    .map((l) => ({ ...l, technicianName: db.technicians.find((t) => t.id === l.technicianId)?.name || '—' }));
  const partMoves = db.stockMovements
    .filter((m) => m.workOrderId === wo.id)
    .map((m) => {
      const part = db.parts.find((pp) => pp.id === m.partId && pp.companyId === wo.companyId);
      return { ...m, partCode: part?.code || '—', partDescription: part?.description || '—', partUnit: part?.unit || 'UN' };
    });
  return {
    ...wo,
    asset: asset ?? null,
    assetTag: asset?.tag || '—',
    assetName: asset?.name || '—',
    assetLocation: asset?.location || '—',
    responsibleName: responsibleNameOf(db, wo),
    checklist,
    laborLogs,
    partMoves,
    executionHours: executionHours(wo),
    rescheduleHistory: wo.rescheduleHistory ?? [],
    photos: wo.photos ?? [],
  };
}
const MAX_IMAGE_DATA_URL = 1_500_000; // ~1,1 MB de imagem em base64
function validImageDataUrl(value: unknown): value is string {
  return typeof value === 'string'
    && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)
    && value.length <= MAX_IMAGE_DATA_URL;
}
function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers.join(';'), ...rows.map((r) => r.map(csvCell).join(';'))].join('\n') + '\n';
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Durability: a mutation is only acknowledged after PostgreSQL commits.
  router.use((_req, res, next) => {
    const originalJson = res.json.bind(res);
    let sent = false;
    res.json = ((body: unknown) => {
      if (sent) return res;
      sent = true;
      void flushDb()
        .then(() => originalJson(body))
        .catch((error: unknown) => {
          console.error('Falha ao persistir no PostgreSQL:', error);
          res.statusCode = 500;
          originalJson({ error: 'Falha ao salvar no banco de dados. Tente novamente.' });
        });
      return res;
    }) as typeof res.json;
    next();
  });

  const authMiddleware = createAuthMiddleware(
    (id) => getDb().users.find((u) => u.id === id),
    (id) => getDb().profiles.find((p) => p.id === id),
    (slug) => getDb().profiles.find((p) => p.slug === slug),
    (companyId) => getDb().companies.find((c) => c.id === companyId)?.status,
  );

  // =========================================================================
  // 0. AUTENTICAÇÃO E BOOTSTRAP INICIAL
  // =========================================================================
  router.get('/auth/status', (_req, res) => {
    const db = getDb();
    syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    const demoMode = isDemoMode();
    const owner = db.users.find((u) => !u.deletedAt && u.isSuperAdmin && u.active);
    const companyMap = new Map(db.companies.filter((c) => !c.deletedAt).map((c) => [c.id, c]));

    const demoAccounts: Array<{
      email: string;
      name: string;
      profileName: string;
      profileSlug: ProfileSlug;
      companyId: number;
      companyName: string;
      companyStatus: CompanyStatus | 'plataforma';
      isSuperAdmin: boolean;
    }> = [];

    if (demoMode && owner) {
      const prof = db.profiles.find((p) => p.id === owner.profileId);
      demoAccounts.push({
        email: owner.email,
        name: owner.name,
        profileName: prof?.name || 'Dono do Sistema',
        profileSlug: prof?.slug || 'super_admin',
        companyId: 0,
        companyName: 'Painel do Dono (Plataforma)',
        companyStatus: 'plataforma',
        isSuperAdmin: true,
      });
    }

    const clientUsers = demoMode ? db.users.filter((u) => !u.deletedAt && u.active && u.isDemo && !u.isSuperAdmin && u.companyId > 0) : [];
    for (const u of clientUsers) {
      const comp = companyMap.get(u.companyId);
      if (!comp) continue;
      const prof = db.profiles.find((p) => p.id === u.profileId);
      // Incluir todos da empresa 1 e os principais perfis das empresas 2 e 3 para teste rápido
      const keep =
        comp.id === 1 ||
        ['admin', 'gestor', 'tecnico', 'operador'].includes(prof?.slug || '');
      if (!keep) continue;
      demoAccounts.push({
        email: u.email,
        name: u.name,
        profileName: prof?.name || '',
        profileSlug: prof?.slug || 'operador',
        companyId: comp.id,
        companyName: comp.name,
        companyStatus: comp.status,
        isSuperAdmin: false,
      });
    }

    res.json({
      needsAdminSetup: !db.adminClaimed,
      demoMode,
      adminEmail: demoMode || !db.adminClaimed ? owner?.email || '' : '',
      demoAccounts: demoMode ? demoAccounts : [],
    });
  });

  router.post('/auth/bootstrap', (req, res) => {
    const db = getDb();
    if (db.adminClaimed) {
      res.status(403).json({
        error: 'A senha inicial de administrador já foi configurada.',
      });
      return;
    }

    const { name, email, password, syncDemoUsers = false } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      syncDemoUsers?: boolean;
    };

    const passwordError = !password ? 'Informe a senha inicial.' : validateStrongPassword(password);
    if (passwordError) {
      res.status(400).json({ error: passwordError });
      return;
    }

    const ownerUser = db.users.find((u) => u.isSuperAdmin && !u.deletedAt);
    if (!ownerUser) {
      res.status(500).json({ error: 'Conta do dono do sistema não encontrada.' });
      return;
    }

    const passwordHash = hashPassword(password!);
    if (name?.trim()) ownerUser.name = name.trim();
    if (email?.trim()) ownerUser.email = email.trim().toLowerCase();
    ownerUser.passwordHash = passwordHash;

    if (isDemoMode() && syncDemoUsers) {
      for (const u of db.users) {
        if (u.isDemo && !u.passwordHash) u.passwordHash = hashPassword(password!);
      }
    }

    db.adminClaimed = true;
    appendAudit(
      ownerUser,
      'auth',
      ownerUser.id,
      'auth',
      'Configuração inicial da senha do dono do sistema concluída',
      null,
      null,
      0,
    );
    saveDb();

    const adminUser = ownerUser;

    const profile = db.profiles.find((p) => p.id === adminUser.profileId)!;
    const token = signSessionToken({
      userId: adminUser.id,
      email: adminUser.email,
      profileSlug: profile.slug,
    });

    res.json({
      token,
      user: sanitizeUser(adminUser, profile),
      profile,
      effectiveProfile: profile,
      profiles: db.profiles,
    });
  });

  // Codigo da empresa: confirma a empresa sem vazar lista de empresas/usuarios.
  router.post('/auth/company-code', (req, res) => {
    if (companyCodeRateLimited(req.ip || 'unknown')) {
      res.status(429).json({ ok: false, error: 'Muitas tentativas. Aguarde um minuto.' });
      return;
    }
    const db = getDb();
    const code = normalizeCompanyCode(String((req.body as { code?: string })?.code || ''));
    const company = code
      ? db.companies.find((c) => !c.deletedAt && normalizeCompanyCode(c.accessCode || '') === code)
      : undefined;
    if (!company) {
      res.status(404).json({ ok: false, error: 'Código de empresa não encontrado.' });
      return;
    }
    res.json({ ok: true, companyName: company.name });
  });

  router.post('/auth/login', (req, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0) {
      saveDb();
    }
    const body = req.body as {
      companyCode?: string; identifier?: string; email?: string;
      password?: string; pin?: string | number;
    };
    const identifier = String(body.identifier || body.email || '').trim().toLowerCase();
    const companyCode = body.companyCode ? normalizeCompanyCode(String(body.companyCode)) : '';
    const hasPin = body.pin !== undefined && body.pin !== null && String(body.pin) !== '';
    if (!identifier || (!hasPin && !body.password)) {
      res.status(400).json({ error: 'Informe usuário/e-mail e senha (ou PIN) para entrar.' });
      return;
    }
    const rateKey = `${companyCode}:${identifier}`;
    if (loginLockedFor(rateKey) > 0) {
      res.status(429).json({ error: 'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.' });
      return;
    }
    const fail = (status = 401, error = 'Usuário ou senha inválidos.') => {
      recordLoginFailure(rateKey);
      res.status(status).json({ error });
    };

    const codeCompany = companyCode
      ? db.companies.find((c) => !c.deletedAt && normalizeCompanyCode(c.accessCode || '') === companyCode)
      : undefined;
    const matchesIdentifier = (u: User) =>
      u.email.toLowerCase() === identifier
      || (u.username || u.email.split('@')[0]).toLowerCase() === identifier;
    // Com codigo, a busca fica restrita a empresa do codigo (isolamento).
    const candidates = db.users.filter((u) => !u.deletedAt && matchesIdentifier(u)
      && (!codeCompany || u.companyId === codeCompany.id || u.isSuperAdmin));
    const user = candidates.length === 1 ? candidates[0] : undefined;

    if (!user || !user.active || (!isDemoMode() && user.isDemo && !user.isSuperAdmin)) {
      fail();
      return;
    }
    // Funcionario exige o codigo da PROPRIA empresa; dono entra sem codigo,
    // mas codigo de empresa inexistente/errado recusa tambem o dono.
    if (user.isSuperAdmin) {
      if (companyCode && !codeCompany) { fail(); return; }
    } else if (!codeCompany || codeCompany.id !== user.companyId) {
      fail();
      return;
    }

    if (hasPin) {
      if (!user.pinHash) { fail(401, 'Usuário ou PIN inválidos.'); return; }
      const lockedUntil = user.pinLockedUntil ? new Date(user.pinLockedUntil).getTime() : 0;
      if (lockedUntil > Date.now()) {
        res.status(429).json({
          error: 'PIN bloqueado por tentativas incorretas. Aguarde e tente novamente.',
          retryAfterSeconds: Math.ceil((lockedUntil - Date.now()) / 1000),
        });
        return;
      }
      if (!verifyPassword(String(body.pin), user.pinHash)) {
        user.pinFailedAttempts = (user.pinFailedAttempts ?? 0) + 1;
        if (user.pinFailedAttempts >= 3) {
          // Bloqueio progressivo: 30s, 60s, 120s... (teto 15 min).
          const lockSeconds = Math.min(900, 30 * 2 ** (user.pinFailedAttempts - 3));
          user.pinLockedUntil = new Date(Date.now() + lockSeconds * 1000).toISOString();
          saveDb();
          res.status(429).json({
            error: 'PIN bloqueado por tentativas incorretas. Aguarde e tente novamente.',
            retryAfterSeconds: lockSeconds,
          });
          return;
        }
        saveDb();
        fail(401, 'Usuário ou PIN inválidos.');
        return;
      }
      user.pinFailedAttempts = 0;
      user.pinLockedUntil = null;
    } else {
      const valid = Boolean(user.passwordHash) && verifyPassword(body.password!, user.passwordHash);
      if (!valid) { fail(); return; }
      if (user.mustChangePassword && user.temporaryPasswordExpiresAt
        && new Date(user.temporaryPasswordExpiresAt) < new Date()) {
        res.status(403).json({ error: 'Senha temporária expirada. Peça uma nova recuperação de acesso.' });
        return;
      }
    }
    loginFailures.delete(rateKey);

    const profile = db.profiles.find((pp) => pp.id === user.profileId)!;
    const company = user.companyId > 0 ? db.companies.find((c) => c.id === user.companyId) : undefined;
    if (
      company &&
      !user.isSuperAdmin &&
      (company.status === 'suspensa' || company.status === 'cancelada' || company.status === 'inadimplente')
    ) {
      const overdue = getOverdueSummary(db, company.id);
      const errorMsg =
        company.status === 'inadimplente'
          ? 'Acesso bloqueado: existem faturas em aberto vencidas. Regularize o pagamento com a administração do Disponzo para liberar o sistema automaticamente.'
          : company.status === 'suspensa'
            ? 'Acesso bloqueado: a assinatura desta empresa está temporariamente suspensa. Entre em contato com o suporte.'
            : 'Acesso bloqueado: esta conta empresarial foi cancelada.';
      res.status(403).json({
        error: errorMsg,
        blockedReason: company.status,
        companyName: company.name,
        overdueAmount: overdue.amount,
        overdueCount: overdue.count,
      });
      return;
    }

    const token = signSessionToken({
      userId: user.id,
      email: user.email,
      profileSlug: profile.slug,
    });

    appendAudit(
      user,
      'auth',
      user.id,
      'auth',
      `Login realizado por ${user.email}${hasPin ? ' (PIN)' : ''}`,
      null,
      null,
      user.isSuperAdmin ? 0 : user.companyId,
    );
    saveDb();

    res.json({
      token,
      user: sanitizeUser(user, profile),
      features: effectiveFeatures(user, profile),
      mustChangePassword: Boolean(user.mustChangePassword),
      company: company ? sanitizeCompanyForClient(company, db) : null,
      profile,
      effectiveProfile: profile,
      profiles: db.profiles,
    });
  });

  // Validação e definição de senha via link de boas-vindas (token hash SHA-256)
  router.get('/auth/validate-invite', (req, res) => {
    const db = getDb();
    const rawToken = String(req.query.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Token de convite ausente.' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken);
    const invite = db.passwordInviteTokens.find((t) => t.tokenHash === tokenHash);
    if (!invite || invite.usedAt || new Date(invite.expiresAt) < new Date()) {
      res.status(400).json({ error: 'Link de ativação inválido ou expirado.' });
      return;
    }
    const company = db.companies.find((c) => c.id === invite.companyId);
    const user = db.users.find((u) => u.id === invite.userId);
    if (!company || !user) {
      res.status(404).json({ error: 'Conta vinculada ao convite não encontrada.' });
      return;
    }
    res.json({
      email: invite.email,
      userName: user.name,
      companyName: company.name,
      expiresAt: invite.expiresAt,
    });
  });

  router.post('/auth/setup-password', (req, res) => {
    const db = getDb();
    const { token: rawToken, password } = req.body as { token?: string; password?: string };
    const setupPasswordError = !password ? 'Informe a senha.' : validateStrongPassword(password);
    if (!rawToken?.trim() || setupPasswordError) {
      res.status(400).json({ error: setupPasswordError || 'Informe um token válido.' });
      return;
    }
    const tokenHash = hashInviteToken(rawToken.trim());
    const invite = db.passwordInviteTokens.find((t) => t.tokenHash === tokenHash);
    if (!invite || invite.usedAt || new Date(invite.expiresAt) < new Date()) {
      res.status(400).json({ error: 'Link de ativação inválido ou expirado.' });
      return;
    }
    const user = db.users.find((u) => u.id === invite.userId && !u.deletedAt);
    const company = db.companies.find((c) => c.id === invite.companyId);
    if (!user || !company) {
      res.status(404).json({ error: 'Usuário ou empresa não encontrado.' });
      return;
    }
    user.passwordHash = hashPassword(password!);
    user.active = true;
    invite.usedAt = new Date().toISOString();

    appendAudit(user, 'auth', user.id, 'auth', `Senha inicial definida via convite (${user.email})`);
    saveDb();

    const profile = db.profiles.find((p) => p.id === user.profileId)!;
    const sessionToken = signSessionToken({
      userId: user.id,
      email: user.email,
      profileSlug: profile.slug,
    });
    res.json({
      token: sessionToken,
      user: sanitizeUser(user, profile),
      company: sanitizeCompanyForClient(company, db),
      profile,
      effectiveProfile: profile,
      profiles: db.profiles,
    });
  });

  router.get('/auth/me', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    const notifAdded = syncAutomaticNotifications(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0 || notifAdded > 0) {
      saveDb();
    }
    const { user, profile, effectiveProfile } = req.auth!;
    const activeCompanyId = getTenantId(req);
    const company =
      activeCompanyId > 0
        ? db.companies.find((c) => c.id === activeCompanyId && !c.deletedAt) || null
        : null;
    const notifications = getVisibleNotifications(db, req.auth!, activeCompanyId);
    const unreadCount = notifications.filter((n) => !n.read).length;
    const ownerUnreadCount = user.isSuperAdmin
      ? getOwnerNotifications(db, user.id).filter((n) => !n.read).length
      : undefined;

    res.json({
      user: sanitizeUser(user, profile),
      features: effectiveFeatures(user, profile),
      mustChangePassword: Boolean(user.mustChangePassword),
      company: company ? sanitizeCompanyForClient(company, db) : null,
      profile,
      effectiveProfile,
      profiles: db.profiles.filter((p) => p.slug !== 'super_admin' || user.isSuperAdmin),
      notifications,
      unreadCount,
      ownerUnreadCount,
      platformSettings: user.isSuperAdmin ? db.platformSettings : undefined,
      availableCompanies: user.isSuperAdmin
        ? db.companies.filter((c) => !c.deletedAt).map((c) => ({ id: c.id, name: c.name, status: c.status }))
        : undefined,
    });
  });


  // Troca de senha (obrigatoria apos senha temporaria de recuperacao).
  router.post('/auth/change-password', authMiddleware, (req: AuthedRequest, res) => {
    const db = getDb();
    const { user, profile } = req.auth!;
    const body = req.body as { currentPassword?: string; newPassword?: string; password?: string };
    const newPassword = body.newPassword || body.password || '';
    const passwordError = validateStrongPassword(newPassword);
    if (passwordError) { res.status(400).json({ error: passwordError }); return; }
    if (!user.mustChangePassword || body.currentPassword) {
      if (!body.currentPassword || !verifyPassword(body.currentPassword, user.passwordHash)) {
        res.status(401).json({ error: 'Senha atual inválida.' });
        return;
      }
      if (body.currentPassword === newPassword) {
        res.status(400).json({ error: 'A nova senha deve ser diferente da atual.' });
        return;
      }
    }
    user.passwordHash = hashPassword(newPassword);
    user.mustChangePassword = false;
    user.temporaryPasswordExpiresAt = null;
    appendAudit(user, 'auth', user.id, 'auth', `Senha alterada por ${user.email}`, null, null,
      user.isSuperAdmin ? 0 : user.companyId);
    saveDb();
    res.json({
      ok: true,
      user: sanitizeUser(user, profile),
      features: effectiveFeatures(user, profile),
      mustChangePassword: false,
    });
  });


  // API pública por chave da empresa (escopos, hash, revogação e auditoria).
  const requireApiKey = (scope: ApiScope) => (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const db = getDb();
    const raw = String(req.headers['x-api-key'] || '').trim()
      || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!raw.startsWith('dsp_live_')) { res.status(401).json({ error: 'Chave de API inválida.' }); return; }
    const hash = hashSecret(raw);
    const key = db.apiKeys.find((k) => !k.deletedAt && !k.revokedAt && timingSafeEqualText(k.keyHash, hash));
    if (!key || (key.expiresAt && new Date(key.expiresAt).getTime() < Date.now())) {
      res.status(401).json({ error: 'Chave de API inválida, expirada ou revogada.' }); return;
    }
    if (!key.scopes.includes(scope)) { res.status(403).json({ error: `Escopo ${scope} não liberado para esta chave.` }); return; }
    const company = db.companies.find((c) => c.id === key.companyId && !c.deletedAt);
    if (!company || ['suspensa','cancelada','inadimplente'].includes(company.status)) {
      res.status(403).json({ error: 'Empresa indisponível para integração.' }); return;
    }
    key.lastUsedAt = new Date().toISOString();
    appendAudit({ id: key.createdByUserId, name: `API ${key.name}`, companyId: key.companyId }, 'api_keys', key.id, 'auth', `API ${key.name} usada (${scope})`, null, null, key.companyId);
    (req as express.Request & { apiCompanyId?: number }).apiCompanyId = key.companyId;
    saveDb(); next();
  };
  const apiCompanyId = (req: express.Request) => (req as express.Request & { apiCompanyId?: number }).apiCompanyId ?? 0;
  router.get('/public/v1/openapi.json', (_req, res) => res.json({
    openapi: '3.0.3', info: { title: 'Disponzo API', version: '1.0.0' },
    servers: [{ url: '/api/public/v1' }],
    components: { securitySchemes: { ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' } } },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/assets': { get: { summary: 'Equipamentos da empresa', responses: { '200': { description: 'OK' } } } },
      '/work-orders': { get: { summary: 'Ordens de serviço', responses: { '200': { description: 'OK' } } },
        post: { summary: 'Criar OS', responses: { '201': { description: 'Criada' } } } },
      '/parts': { get: { summary: 'Peças e saldos', responses: { '200': { description: 'OK' } } } },
      '/preventives': { get: { summary: 'Planos preventivos', responses: { '200': { description: 'OK' } } } },
      '/reliability': { get: { summary: 'Painel de confiabilidade', responses: { '200': { description: 'OK' } } } },
    },
    'x-scopes': API_SCOPES, 'x-webhook-events': WEBHOOK_EVENTS,
    'x-webhook-signature': 'X-Disponzo-Signature: sha256=HMAC_SHA256(sha256(segredo), timestamp + "." + corpo)',
  }));
  router.get('/public/v1/assets', requireApiKey('assets:read'), (req, res) => {
    const companyId = apiCompanyId(req);
    res.json({ data: getActiveAssets(getDb(), companyId).map((a) => ({ id:a.id, tag:a.tag, name:a.name, status:a.status, criticality:a.criticality, location:a.location, hourMeter:a.hourMeter ?? a.operatingHours })) });
  });
  router.get('/public/v1/work-orders', requireApiKey('work_orders:read'), (req, res) => {
    const companyId = apiCompanyId(req);
    res.json({ data: getActiveOrders(getDb(), companyId).slice(0, 500).map((w) => ({ id:w.id, code:w.code, assetId:w.assetId, description:w.description, type:w.orderType, priority:w.priority, status:w.status, scheduledAt:w.scheduledAt || w.dueDate, completedAt:w.completedAt, totalCost:w.totalCost })) });
  });
  router.post('/public/v1/work-orders', requireApiKey('work_orders:create'), (req, res) => {
    const db = getDb(); const companyId = apiCompanyId(req);
    const body = req.body as { assetId?: number; assetTag?: string; description?: string; priority?: WorkOrder['priority']; scheduledAt?: string };
    const asset = db.assets.find((a) => !a.deletedAt && a.companyId === companyId && (a.id === Number(body.assetId) || (body.assetTag && a.tag.toUpperCase() === body.assetTag.toUpperCase())));
    if (!asset || !body.description?.trim()) { res.status(400).json({ error: 'Informe assetId ou assetTag válido e description.' }); return; }
    const id = nextId(db.workOrders); const code = `OS-${String(id).padStart(4,'0')}`; const now = new Date().toISOString();
    const created: WorkOrder = { id, companyId, code, assetId: asset.id, requestId:null, requesterId:null, responsibleId:null, specialtyId:1,
      orderType:'corretiva_planejada', priority: body.priority || 'media', status: body.scheduledAt ? 'programada' : 'aberta',
      description: body.description.trim(), teamName:'Equipe Manutenção', dueDate: body.scheduledAt || new Date(Date.now()+3*86400000).toISOString(),
      scheduledAt: body.scheduledAt, estimatedHours:2, actualHours:0, downtimeHours:0, symptom:'', failureMode:'', rootCause:'', actionTaken:'',
      noPartsUsedConfirmed:false, laborCost:0, partsCost:0, thirdPartyCost:0, totalCost:0, openedAt:now, completedAt:null, deletedAt:null };
    db.workOrders.push(created);
    const base = nextId(db.workOrderChecklistItems);
    db.workOrderChecklistItems.push(
      { id:base, companyId, workOrderId:id, label:'Bloqueio e etiquetagem LOTO executados', checked:false, evidencePhotoUrl:'', sortOrder:1 },
      { id:base+1, companyId, workOrderId:id, label:'Execução técnica e limpeza da área', checked:false, evidencePhotoUrl:'', sortOrder:2 },
      { id:base+2, companyId, workOrderId:id, label:'Teste funcional e liberação operacional', checked:false, evidencePhotoUrl:'', sortOrder:3 });
    notifyInternal(db, { companyId, type:'os_atribuida', title:`OS criada via API · ${code}`, message: created.description, targetEntityId:id, assetId:asset.id, targetRoles:['admin','gestor','pcm','supervisor'] });
    appendAudit({ id:0, name:'API pública', companyId }, 'work_orders', id, 'create', `OS ${code} criada via API`, null, null, companyId);
    emitWebhook(db, companyId, 'work_order.created', { workOrderId:id, code, assetId:asset.id, status:created.status, source:'api' });
    saveDb(); res.status(201).json({ data:{ id, code, assetId:asset.id, status:created.status } });
  });
  router.get('/public/v1/parts', requireApiKey('parts:read'), (req, res) => {
    res.json({ data: getActiveParts(getDb(), apiCompanyId(req)).map((p) => ({ id:p.id, code:p.code, description:p.description, unit:p.unit, balance:p.balance, minStock:p.minStock })) });
  });
  router.get('/public/v1/preventives', requireApiKey('preventives:read'), (req, res) => {
    const companyId = apiCompanyId(req);
    res.json({ data: getDb().preventivePlans.filter((p) => !p.deletedAt && p.companyId === companyId).map((p) => ({ id:p.id, code:p.code, assetId:p.assetId, title:p.title, nextExecutionAt:p.nextExecutionAt, nextHourMeter:p.nextHourMeter ?? null, active:p.active })) });
  });
  router.get('/public/v1/reliability', requireApiKey('reliability:read'), (req, res) => {
    res.json({ data: buildReliabilityPanel(getDb(), apiCompanyId(req)) });
  });

  // Todas as rotas abaixo exigem autenticação
  router.use(authMiddleware);

  // Registrar automaticamente em auditoria qualquer alteração feita pelo Dono dentro de uma empresa cliente
  router.use((req: AuthedRequest, res, next) => {
    const method = req.method.toUpperCase();
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const path = req.path || '';
    const hdrCompany = Number(req.headers['x-company-id'] || 0);
    if (
      isMutating &&
      req.auth?.user.isSuperAdmin &&
      hdrCompany > 0 &&
      !path.startsWith('/owner/') &&
      !path.startsWith('/companies') &&
      !path.startsWith('/subscription-plans')
    ) {
      const beforeLen = getDb().auditLogs.length;
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          const db = getDb();
          const newCount = db.auditLogs.length - beforeLen;
          if (newCount > 0) {
            for (let i = 0; i < Math.min(newCount, 3); i++) {
              const entry = db.auditLogs[i];
              if (entry && entry.userId === req.auth!.user.id && !entry.viaOwnerAccess) {
                entry.companyId = hdrCompany;
                entry.viaOwnerAccess = true;
                if (!entry.summary.includes('via acesso do dono')) {
                  entry.summary = `${entry.summary} (via acesso do dono do sistema)`;
                }
              }
            }
            saveDb();
          }
        }
      });
    }
    next();
  });

  // =========================================================================
  // 0.1 CENTRAL DE NOTIFICAÇÕES, PREFERÊNCIAS E CONFIGURAÇÕES DA EMPRESA
  // =========================================================================
  router.get('/notifications', (req: AuthedRequest, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    const notifAdded = syncAutomaticNotifications(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0 || notifAdded > 0) {
      saveDb();
    }
    const activeCompanyId = getTenantId(req);
    const allVisible = getVisibleNotifications(db, req.auth!, activeCompanyId);
    const unreadCount = allVisible.filter((n) => !n.read).length;

    const { type, period, search, onlyUnread } = req.query as Record<string, string>;
    const now = Date.now();
    const filtered = allVisible.filter((n) => {
      if (type && n.type !== type) return false;
      if (onlyUnread === 'true' && n.read) return false;
      if (period) {
        const diffDays = (now - new Date(n.createdAt).getTime()) / 86400000;
        if (period === 'hoje' && diffDays > 1) return false;
        if (period === '7d' && diffDays > 7) return false;
        if (period === '30d' && diffDays > 30) return false;
        if (period === '90d' && diffDays > 90) return false;
      }
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${n.title} ${n.message} ${n.assetTag || ''} ${n.assetName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.json({
      notifications: filtered,
      unreadCount,
      totalVisible: allVisible.length,
    });
  });

  router.patch('/notifications/read-all', (req: AuthedRequest, res) => {
    const db = getDb();
    const { user, profile, effectiveProfile } = req.auth!;
    const activeCompanyId = getTenantId(req);
    const simulatedRole =
      effectiveProfile.slug !== profile.slug ? effectiveProfile.slug : null;

    for (const n of db.notifications) {
      if (
        canUserReceiveNotification(n, user, effectiveProfile.slug, {
          simulatedRole,
          activeCompanyId,
          referenceDate: nowInSaoPaulo(),
        })
      ) {
        if (!Array.isArray(n.readByUserIds)) n.readByUserIds = [];
        if (!n.readByUserIds.includes(user.id)) {
          n.readByUserIds.push(user.id);
        }
      }
    }
    saveDb();
    res.json({ ok: true });
  });

  router.patch('/notifications/:id/read', (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const { user, profile, effectiveProfile } = req.auth!;
    const activeCompanyId = getTenantId(req);
    const simulatedRole =
      effectiveProfile.slug !== profile.slug ? effectiveProfile.slug : null;

    const notif = db.notifications.find((n) => n.id === id);
    if (
      !notif ||
      !canUserReceiveNotification(notif, user, effectiveProfile.slug, {
        simulatedRole,
        activeCompanyId,
        referenceDate: nowInSaoPaulo(),
      })
    ) {
      res.status(404).json({ error: 'Notificação não encontrada.' });
      return;
    }

    if (!Array.isArray(notif.readByUserIds)) notif.readByUserIds = [];
    if (!notif.readByUserIds.includes(user.id)) {
      notif.readByUserIds.push(user.id);
      saveDb();
    }

    res.json({ notification: formatNotificationForUser(notif, user.id) });
  });

  router.post('/notifications/:id/merge-decision', (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const { user, effectiveProfile } = req.auth!;
    const canDecide =
      Boolean(effectiveProfile.permissions.preventivas?.edit) ||
      Boolean(effectiveProfile.permissions.preventivas?.approve);

    if (!canDecide) {
      res.status(403).json({
        error: 'Seu perfil não possui permissão para agrupar ou reagendar preventivas.',
      });
      return;
    }

    const companyId = getTenantId(req);
    const notif = db.notifications.find((n) => n.id === id);
    if (
      !notif ||
      notif.companyId !== companyId ||
      notif.type !== 'preventivas_agrupaveis' ||
      !notif.mergeData
    ) {
      res.status(404).json({ error: 'Notificação de agrupamento não encontrada.' });
      return;
    }

    if (notif.mergeData.decision !== 'pendente') {
      res.status(400).json({
        error: `Esta sugestão já foi decidida (${notif.mergeData.decision === 'juntas' ? 'agrupadas' : 'mantidas separadas'}).`,
      });
      return;
    }

    const { decision } = req.body as { decision?: 'juntas' | 'separadas' };
    if (decision !== 'juntas' && decision !== 'separadas') {
      res.status(400).json({ error: 'Decisão inválida. Informe juntas ou separadas.' });
      return;
    }

    const now = new Date().toISOString();
    let createdOrder: WorkOrder | null = null;

    if (decision === 'juntas') {
      const plans = db.preventivePlans.filter(
        (p) => !p.deletedAt && p.companyId === companyId && notif.mergeData!.planIds.includes(p.id),
      );
      if (plans.length === 0) {
        res.status(400).json({ error: 'Planos preventivos vinculados não encontrados.' });
        return;
      }

      const asset = db.assets.find((a) => a.id === notif.mergeData!.assetId && a.companyId === companyId);
      const woId = nextId(db.workOrders);
      const woCode = `OS-${String(woId).padStart(4, '0')}`;
      const responsibleId = plans.find((p) => p.responsibleId)?.responsibleId ?? null;
      const tech = db.technicians.find((t) => t.id === responsibleId && t.companyId === companyId);
      const targetDate = notif.mergeData.suggestedDate.slice(0, 10);

      createdOrder = {
        id: woId,
        companyId,
        code: woCode,
        assetId: notif.mergeData.assetId,
        requestId: null,
        requesterId: user.id,
        responsibleId,
        specialtyId: tech?.specialtyId || 1,
        orderType: 'preventiva',
        priority: 'alta',
        status: 'programada',
        description: `[${plans.map((p) => p.code).join(' + ')}] Execução conjunta: ${plans.map((p) => p.title).join(' + ')}`,
        teamName: 'Equipe Preventiva',
        dueDate: `${targetDate}T17:00:00.000Z`,
        estimatedHours: round2(plans.length * 2.0),
        actualHours: 0,
        downtimeHours: 0,
        symptom: 'Execução agrupada de planos preventivos próximos',
        failureMode: 'Preventiva Agrupada',
        rootCause: '',
        actionTaken: '',
        laborCost: 0,
        partsCost: 0,
        thirdPartyCost: 0,
        totalCost: 0,
        openedAt: now,
        completedAt: null,
        deletedAt: null,
      };
      db.workOrders.push(createdOrder);

      let checkId = nextId(db.workOrderChecklistItems);
      let sortOrder = 1;
      for (const plan of plans) {
        for (const task of plan.tasks) {
          db.workOrderChecklistItems.push({
            id: checkId++,
            companyId,
            workOrderId: woId,
            label: `[${plan.code}] ${task}`,
            checked: false,
            evidencePhotoUrl: '',
            sortOrder: sortOrder++,
          });
        }
        const nextDate = new Date(`${plan.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        if (plan.frequencyType === 'dias') {
          nextDate.setUTCDate(nextDate.getUTCDate() + plan.intervalValue);
        } else {
          nextDate.setUTCDate(nextDate.getUTCDate() + 30);
        }
        plan.lastExecutionAt = plan.nextExecutionAt;
        plan.nextExecutionAt = nextDate.toISOString().slice(0, 10);
      }

      notif.mergeData = {
        ...notif.mergeData,
        decision: 'juntas',
        combinedWorkOrderId: woId,
        combinedWorkOrderCode: woCode,
        decidedAt: now,
        decidedByName: user.name,
      };
      notif.moduleLink = 'ordens_servico';
      notif.targetEntityId = woId;
      notif.message = `Planos ${plans.map((p) => p.code).join(' e ')} agrupados na ${woCode} para ${asset?.tag || 'equipamento'}.`;

      emitWorkOrderEventNotifications(db, createdOrder, asset, { isNew: true });
      appendAudit(
        user,
        'preventive_plans',
        woId,
        'create',
        `Preventivas ${plans.map((p) => p.code).join(' + ')} agrupadas na ${woCode}`,
      );
    } else {
      notif.mergeData = {
        ...notif.mergeData,
        decision: 'separadas',
        decidedAt: now,
        decidedByName: user.name,
      };
      notif.message = `${notif.mergeData.planCodes.join(' e ')} mantidas em execuções separadas conforme decisão de ${user.name}.`;
      appendAudit(
        user,
        'notifications',
        notif.id,
        'update',
        `Agrupamento de ${notif.mergeData.planCodes.join(' + ')} recusado (mantidas separadas)`,
      );
    }

    if (!Array.isArray(notif.readByUserIds)) notif.readByUserIds = [];
    if (!notif.readByUserIds.includes(user.id)) {
      notif.readByUserIds.push(user.id);
    }

    saveDb();
    res.json({
      notification: formatNotificationForUser(notif, user.id),
      workOrder: createdOrder,
    });
  });

  router.get('/notifications/preferences', (req: AuthedRequest, res) => {
    const user = req.auth!.user;
    res.json({
      preferences: getEffectivePreferences(user),
      isSuperAdmin: Boolean(user.isSuperAdmin),
    });
  });

  router.put('/notifications/preferences', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.auth!.user;
    const body = req.body as Partial<UserNotificationPreferences>;
    const current = getEffectivePreferences(user);
    const updated: UserNotificationPreferences = { ...current };

    for (const key of ALL_NOTIFICATION_TYPES) {
      if (typeof body[key] === 'boolean') {
        updated[key] = body[key] as boolean;
      }
    }

    user.notificationPreferences = updated;
    appendAudit(
      user,
      'users',
      user.id,
      'update',
      `Preferências de notificação atualizadas por ${user.name}`,
    );
    saveDb();
    res.json({ preferences: updated });
  });

  router.get('/company/settings', (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const { effectiveProfile } = req.auth!;
    const company = db.companies.find((c) => c.id === companyId);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    const canEdit =
      ['admin', 'gestor', 'pcm'].includes(effectiveProfile.slug) ||
      Boolean(effectiveProfile.permissions.administracao?.edit);
    res.json({ company: sanitizeCompanyForClient(company, db), canEdit });
  });

  router.put('/company/settings', (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const { user, effectiveProfile } = req.auth!;
    const canEdit =
      ['admin', 'gestor', 'pcm'].includes(effectiveProfile.slug) ||
      Boolean(effectiveProfile.permissions.administracao?.edit);
    if (!canEdit) {
      res.status(403).json({
        error: 'Apenas Administrador, Gestor ou PCM podem alterar configurações de notificação da empresa.',
      });
      return;
    }

    const company = db.companies.find((c) => c.id === companyId);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }

    const { plannedAlertDays, preventiveMergeWindowDays, retentionDays } = req.body as {
      plannedAlertDays?: number[];
      preventiveMergeWindowDays?: number;
      retentionDays?: number;
    };

    if (Array.isArray(plannedAlertDays)) {
      const cleaned = Array.from(
        new Set(
          plannedAlertDays
            .map((d) => Math.trunc(Number(d)))
            .filter((d) => Number.isFinite(d) && d >= 0 && d <= 90),
        ),
      ).sort((a, b) => b - a);
      if (cleaned.length === 0) {
        res.status(400).json({
          error: 'Informe ao menos um prazo válido de antecedência (0 a 90 dias).',
        });
        return;
      }
      company.plannedAlertDays = cleaned;
    }

    if (preventiveMergeWindowDays !== undefined) {
      const win = Math.trunc(Number(preventiveMergeWindowDays));
      if (!Number.isFinite(win) || win < 1 || win > 60) {
        res.status(400).json({
          error: 'A janela de agrupamento de preventivas deve ficar entre 1 e 60 dias.',
        });
        return;
      }
      company.preventiveMergeWindowDays = win;
    }

    if (retentionDays !== undefined) {
      const ret = Math.trunc(Number(retentionDays));
      if (!Number.isFinite(ret) || ret < 90 || ret > 730) {
        res.status(400).json({
          error: 'A retenção do histórico deve ser de no mínimo 90 dias.',
        });
        return;
      }
      company.retentionDays = ret;
    }

    const generatedNotificationsCount = syncAutomaticNotifications(db);
    appendAudit(
      user,
      'companies',
      company.id,
      'update',
      `Configurações de alerta atualizadas: antecedência [${company.plannedAlertDays.join(', ')}]d, janela agrupamento ${company.preventiveMergeWindowDays}d`,
    );
    saveDb();
    res.json({ company: sanitizeCompanyForClient(company, db), generatedNotificationsCount });
  });

  // =========================================================================
  // 0.2 AMBIENTE 1 — PAINEL DO DONO DO PROGRAMA (SUPER ADMINISTRADOR)
  // =========================================================================
  router.get('/owner/dashboard', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0) {
      saveDb();
    }
    const metrics = computeOwnerBusinessMetrics(db, nowInSaoPaulo());
    const refMid = new Date(`${dateOnlyInSaoPaulo()}T12:00:00Z`).getTime();

    const expiringTrials = db.companies
      .filter((c) => !c.deletedAt && c.status === 'em_teste' && c.trialEndsAt)
      .map((c) => {
        const daysLeft = Math.round(
          (new Date(`${c.trialEndsAt!.slice(0, 10)}T12:00:00Z`).getTime() - refMid) / 86400000,
        );
        return {
          id: c.id,
          name: c.name,
          planName: c.planName,
          trialEndsAt: c.trialEndsAt,
          daysLeft,
        };
      })
      .sort((a, b) => a.daysLeft - b.daysLeft);

    const overdueCompaniesList = db.companies
      .filter((c) => !c.deletedAt && c.status === 'inadimplente')
      .map((c) => {
        const overdue = getOverdueSummary(db, c.id);
        return {
          id: c.id,
          name: c.name,
          planName: c.planName,
          overdueAmount: overdue.amount,
          overdueCount: overdue.count,
        };
      });

    const ownerUnreadCount = getOwnerNotifications(db, req.auth!.user.id).filter((n) => !n.read).length;

    res.json({
      metrics,
      platformSettings: db.platformSettings,
      expiringTrials,
      overdueCompaniesList,
      ownerUnreadCount,
    });
  });

  router.get('/owner/settings', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    res.json({ platformSettings: db.platformSettings });
  });

  router.put('/owner/settings', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { overdueDaysToBlock, trialEndingAlertDays, invoiceDueAlertDays } = req.body as {
      overdueDaysToBlock?: number;
      trialEndingAlertDays?: number;
      invoiceDueAlertDays?: number;
    };

    if (overdueDaysToBlock !== undefined) {
      db.platformSettings.overdueDaysToBlock = Math.max(1, Math.min(90, Math.trunc(Number(overdueDaysToBlock))));
    }
    if (trialEndingAlertDays !== undefined) {
      db.platformSettings.trialEndingAlertDays = Math.max(1, Math.min(30, Math.trunc(Number(trialEndingAlertDays))));
    }
    if (invoiceDueAlertDays !== undefined) {
      db.platformSettings.invoiceDueAlertDays = Math.max(1, Math.min(30, Math.trunc(Number(invoiceDueAlertDays))));
    }

    const syncResult = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    appendAudit(
      req.auth!.user,
      'platform_settings',
      0,
      'update',
      `Regras financeiras atualizadas: bloquear após ${db.platformSettings.overdueDaysToBlock} dia(s) de atraso`,
      null,
      db.platformSettings,
      0,
    );
    saveDb();
    res.json({ platformSettings: db.platformSettings, syncResult });
  });

  router.get('/owner/notifications', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0) {
      saveDb();
    }
    const { type } = req.query as Record<string, string>;
    const all = getOwnerNotifications(db, req.auth!.user.id);
    const filtered = type ? all.filter((n) => n.type === type) : all;
    res.json({
      notifications: filtered,
      unreadCount: all.filter((n) => !n.read).length,
      totalVisible: all.length,
    });
  });

  router.patch('/owner/notifications/read-all', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.auth!.user.id;
    for (const n of db.notifications) {
      if (n.companyId === 0 || n.superAdminOnly || OWNER_NOTIFICATION_TYPES.includes(n.type)) {
        if (!Array.isArray(n.readByUserIds)) n.readByUserIds = [];
        if (!n.readByUserIds.includes(userId)) n.readByUserIds.push(userId);
      }
    }
    saveDb();
    res.json({ ok: true });
  });

  router.patch('/owner/notifications/:id/read', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const userId = req.auth!.user.id;
    const notif = db.notifications.find(
      (n) =>
        n.id === id &&
        (n.companyId === 0 || n.superAdminOnly || OWNER_NOTIFICATION_TYPES.includes(n.type)),
    );
    if (!notif) {
      res.status(404).json({ error: 'Notificação do dono não encontrada.' });
      return;
    }
    if (!Array.isArray(notif.readByUserIds)) notif.readByUserIds = [];
    if (!notif.readByUserIds.includes(userId)) {
      notif.readByUserIds.push(userId);
      saveDb();
    }
    res.json({ notification: formatNotificationForUser(notif, userId) });
  });

  router.get('/owner/invoices', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const billingSync = syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    if (billingSync.updatedInvoices > 0 || billingSync.statusChanges > 0 || billingSync.newNotifications > 0) {
      saveDb();
    }
    const { companyId, status, month } = req.query as Record<string, string>;
    const list = db.invoices
      .filter((i) => !i.deletedAt)
      .filter((i) => (!companyId || i.companyId === Number(companyId)))
      .filter((i) => (!status || i.status === (status as InvoiceStatus)))
      .filter((i) => (!month || i.referenceMonth === month))
      .sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth) || b.dueDate.localeCompare(a.dueDate) || b.id - a.id);

    const summary = {
      received: round2(list.reduce((s, i) => s + Number(i.paidAmount || 0), 0)),
      pending: round2(
        list
          .filter((i) => i.status === 'pendente' || i.status === 'parcial')
          .reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0),
      ),
      overdue: round2(
        list
          .filter((i) => i.status === 'vencida')
          .reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0),
      ),
    };

    res.json({
      invoices: list,
      summary,
      platformSettings: db.platformSettings,
      companies: db.companies.filter((c) => !c.deletedAt).map((c) => ({ id: c.id, name: c.name, status: c.status })),
    });
  });

  router.post('/owner/invoices/generate-next', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { companyId, referenceMonth } = req.body as { companyId?: number; referenceMonth?: string };
    const defaultNext = getNextMonthRef(dateOnlyInSaoPaulo().slice(0, 7));
    const targetMonth = referenceMonth && /^\d{4}-\d{2}$/.test(referenceMonth) ? referenceMonth : defaultNext;

    const targets = db.companies.filter(
      (c) =>
        !c.deletedAt &&
        c.status !== 'cancelada' &&
        (!companyId || c.id === Number(companyId)),
    );

    const created: typeof db.invoices = [];
    for (const c of targets) {
      const existed = db.invoices.some(
        (inv) => !inv.deletedAt && inv.companyId === c.id && inv.referenceMonth === targetMonth,
      );
      const inv = ensureInvoiceForMonth(db, c, targetMonth);
      if (inv && !existed) created.push(inv);
    }

    appendAudit(
      req.auth!.user,
      'invoices',
      0,
      'create',
      `Geração de faturas para competência ${targetMonth}: ${created.length} nova(s) fatura(s)`,
      null,
      { targetMonth, count: created.length },
      0,
    );
    saveDb();
    res.status(201).json({ generatedCount: created.length, referenceMonth: targetMonth, invoices: created });
  });

  router.post('/owner/invoices/:id/pay', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const invoice = db.invoices.find((i) => i.id === id && !i.deletedAt);
    if (!invoice) {
      res.status(404).json({ error: 'Fatura não encontrada.' });
      return;
    }
    if (invoice.status === 'cancelada') {
      res.status(400).json({ error: 'Não é possível dar baixa em fatura cancelada.' });
      return;
    }

    const { paidAmount, paymentMethod, paidAt, notes } = req.body as {
      paidAmount?: number;
      paymentMethod?: PaymentMethod;
      paidAt?: string;
      notes?: string;
    };

    const remaining = round2(Math.max(0, invoice.amount - invoice.paidAmount));
    const amountToApply = paidAmount !== undefined ? Number(paidAmount) : remaining;
    if (!Number.isFinite(amountToApply) || amountToApply <= 0) {
      res.status(400).json({ error: 'Informe um valor de pagamento válido maior que zero.' });
      return;
    }
    const validMethods: PaymentMethod[] = ['pix', 'boleto', 'cartao', 'transferencia'];
    const method: PaymentMethod = validMethods.includes(paymentMethod as PaymentMethod)
      ? (paymentMethod as PaymentMethod)
      : 'pix';

    const beforeStatus = invoice.status;
    applyInvoicePayment(invoice, {
      paidAmount: amountToApply,
      paymentMethod: method,
      paidAt: paidAt || dateOnlyInSaoPaulo(),
      notes,
    });

    const company = db.companies.find((c) => c.id === invoice.companyId && !c.deletedAt);
    const prevCompanyStatus = company?.status;
    syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());

    appendAudit(
      req.auth!.user,
      'invoices',
      invoice.id,
      'update',
      `Baixa ${invoice.status === 'paga' ? 'total' : 'parcial'} na fatura ${invoice.referenceMonth} de ${invoice.companyName}: R$ ${round2(amountToApply).toFixed(2)} (${method})${prevCompanyStatus === 'inadimplente' && company?.status === 'ativa' ? ' — empresa reativada automaticamente!' : ''}`,
      { status: beforeStatus, companyStatus: prevCompanyStatus },
      { status: invoice.status, paidAmount: invoice.paidAmount, companyStatus: company?.status },
      0,
    );
    saveDb();
    res.json({
      invoice,
      company: company ? sanitizeCompanyForClient(company, db) : null,
      reactivated: prevCompanyStatus === 'inadimplente' && company?.status === 'ativa',
    });
  });

  router.patch('/owner/invoices/:id/cancel', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const invoice = db.invoices.find((i) => i.id === id && !i.deletedAt);
    if (!invoice) {
      res.status(404).json({ error: 'Fatura não encontrada.' });
      return;
    }
    invoice.status = 'cancelada';
    syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    appendAudit(
      req.auth!.user,
      'invoices',
      invoice.id,
      'status',
      `Fatura ${invoice.referenceMonth} de ${invoice.companyName} cancelada`,
      null,
      null,
      0,
    );
    saveDb();
    res.json({ invoice });
  });

  router.get('/owner/audit-logs', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { onlyImpersonation } = req.query as Record<string, string>;
    const logs = db.auditLogs
      .filter((l) => {
        if (onlyImpersonation === 'true') {
          return l.action === 'impersonation' || l.viaOwnerAccess === true;
        }
        return (
          l.companyId === 0 ||
          l.action === 'impersonation' ||
          l.viaOwnerAccess === true ||
          ['companies', 'invoices', 'subscription_plans', 'platform_settings'].includes(l.entity)
        );
      })
      .slice(0, 200);
    res.json({ auditLogs: logs });
  });

  router.post('/owner/enter-company/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = Number(req.params.id);
    const company = db.companies.find((c) => c.id === companyId && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa cliente não encontrada.' });
      return;
    }
    appendAudit(
      req.auth!.user,
      'companies',
      company.id,
      'impersonation',
      `Dono do sistema entrou na empresa ${company.name} (CNPJ ${company.cnpj})`,
      null,
      { companyId: company.id, companyName: company.name, companyStatus: company.status },
      company.id,
      true,
    );
    saveDb();
    res.json({ company: sanitizeCompanyForClient(company, db) });
  });

  router.post('/owner/exit-company', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const { companyId } = req.body as { companyId?: number };
    const company = companyId
      ? db.companies.find((c) => c.id === Number(companyId) && !c.deletedAt)
      : undefined;
    appendAudit(
      req.auth!.user,
      'companies',
      company?.id ?? 0,
      'impersonation',
      company
        ? `Dono do sistema saiu da empresa ${company.name} e retornou ao Painel do Dono`
        : 'Dono do sistema retornou ao Painel do Dono',
      null,
      null,
      company?.id ?? 0,
      true,
    );
    saveDb();
    res.json({ ok: true });
  });

  router.get('/subscription-plans', (_req, res) => {
    const db = getDb();
    res.json({ plans: db.subscriptionPlans.filter((p) => !p.deletedAt) });
  });

  router.post('/subscription-plans', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<SubscriptionPlan>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Informe o nome do plano de assinatura.' });
      return;
    }
    const id = nextId(db.subscriptionPlans);
    const slugRaw = body.name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_');
    const created: SubscriptionPlan = {
      id,
      slug: (body.slug || slugRaw || 'profissional') as SubscriptionPlanSlug,
      name: body.name.trim(),
      description: body.description?.trim() || '',
      monthlyPrice: Math.max(0, Number(body.monthlyPrice || 0)),
      maxUsers: Math.max(1, Math.trunc(Number(body.maxUsers || 10))),
      maxEquipment: Math.max(1, Math.trunc(Number(body.maxEquipment || 50))),
      enabledModules: Array.isArray(body.enabledModules)
        ? Array.from(new Set(body.enabledModules))
        : ['dashboard', 'ativos', 'solicitacoes', 'ordens_servico', 'preventivas', 'notificacoes'],
      active: true,
      deletedAt: null,
    };
    db.subscriptionPlans.push(created);
    appendAudit(req.auth!.user, 'subscription_plans', created.id, 'create', `Plano ${created.name} criado`, null, created, 0);
    saveDb();
    res.status(201).json({ plan: created });
  });

  router.put('/subscription-plans/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const plan = db.subscriptionPlans.find((p) => p.id === id && !p.deletedAt);
    if (!plan) {
      res.status(404).json({ error: 'Plano de assinatura não encontrado.' });
      return;
    }
    const body = req.body as Partial<SubscriptionPlan>;
    if (body.name?.trim()) plan.name = body.name.trim();
    if (body.description !== undefined) plan.description = body.description.trim();
    if (body.monthlyPrice !== undefined) plan.monthlyPrice = Math.max(0, Number(body.monthlyPrice));
    if (body.maxUsers !== undefined) plan.maxUsers = Math.max(1, Math.trunc(Number(body.maxUsers)));
    if (body.maxEquipment !== undefined) plan.maxEquipment = Math.max(1, Math.trunc(Number(body.maxEquipment)));
    if (Array.isArray(body.enabledModules)) {
      plan.enabledModules = Array.from(new Set(body.enabledModules));
    }
    for (const c of db.companies) {
      if (c.planId === plan.id) c.planName = plan.name;
    }
    appendAudit(req.auth!.user, 'subscription_plans', plan.id, 'update', `Plano ${plan.name} atualizado`, null, plan, 0);
    saveDb();
    res.json({ plan });
  });

  router.get('/companies', requireSuperAdmin, (_req, res) => {
    const db = getDb();
    syncInvoicesAndOverdueStatus(db, nowInSaoPaulo());
    const refMs = new Date(`${dateOnlyInSaoPaulo()}T12:00:00Z`).getTime();
    const companies = db.companies
      .filter((c) => !c.deletedAt)
      .map((c) => {
        const usersCount = db.users.filter((u) => !u.deletedAt && u.companyId === c.id).length;
        const equipmentCount = db.assets.filter(
          (a) => !a.deletedAt && a.companyId === c.id && a.hierarchyLevel === 'maquina',
        ).length;
        const ordersCount = db.workOrders.filter((w) => !w.deletedAt && w.companyId === c.id).length;
        const expMs = new Date(`${c.subscriptionExpiresAt.slice(0, 10)}T12:00:00Z`).getTime();
        const daysToExpire = Math.round((expMs - refMs) / 86400000);
        const overdue = getOverdueSummary(db, c.id);
        return {
          ...sanitizeCompanyForClient(c, db),
          usersCount,
          equipmentCount,
          ordersCount,
          daysToExpire,
          expiringSoon: daysToExpire <= 15,
          overdueAmount: overdue.amount,
          overdueCount: overdue.count,
        };
      });
    res.json({ companies, plans: db.subscriptionPlans.filter((p) => !p.deletedAt) });
  });

  router.post('/companies', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<Company> & {
      adminName?: string;
      adminEmail?: string;
      adminPassword?: string;
    };
    if (!body.name?.trim() || !body.razaoSocial?.trim() || !body.cnpj?.trim()) {
      res.status(400).json({ error: 'Razão Social, Nome Fantasia e CNPJ são obrigatórios.' });
      return;
    }
    if (!body.adminEmail?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.adminEmail.trim())) {
      res.status(400).json({ error: 'Informe um e-mail válido para o primeiro Administrador da empresa.' });
      return;
    }
    const normalizedAdminEmail = body.adminEmail.trim().toLowerCase();
    if (db.users.some((u) => !u.deletedAt && u.email.toLowerCase() === normalizedAdminEmail)) {
      res.status(400).json({ error: 'Já existe um usuário com este e-mail de administrador.' });
      return;
    }

    const plan = db.subscriptionPlans.find((p) => p.id === Number(body.planId)) || db.subscriptionPlans[0];
    const id = nextId(db.companies);
    let accessCode = normalizeCompanyCode(String(body.accessCode || body.name || ''));
    if (!accessCode) accessCode = `EMPRESA${id}`;
    if (db.companies.some((c) => !c.deletedAt
      && normalizeCompanyCode(c.accessCode || '') === accessCode)) {
      accessCode = `${accessCode}${id}`;
    }
    const todayDate = new Date(nowInSaoPaulo());
    const today = todayDate.toISOString().slice(0, 10);
    const trialDays = Math.max(0, Math.trunc(Number(body.trialDays ?? 14)));
    const status: CompanyStatus = (body.status as CompanyStatus) || (trialDays > 0 ? 'em_teste' : 'ativa');
    const trialEndsDate = new Date(todayDate);
    trialEndsDate.setUTCDate(trialEndsDate.getUTCDate() + trialDays);
    const defaultExp = new Date(todayDate);
    defaultExp.setUTCDate(defaultExp.getUTCDate() + 30);
    const monthlyValue = body.monthlyValue !== undefined ? Math.max(0, Number(body.monthlyValue)) : plan.monthlyPrice;
    const billingDueDay = Math.max(1, Math.min(28, Math.trunc(Number(body.billingDueDay || 10))));

    const company: Company = {
      id,
      razaoSocial: body.razaoSocial.trim(),
      name: body.name.trim(),
      cnpj: body.cnpj.trim(),
      address: body.address?.trim() || '',
      city: body.city?.trim() || '',
      state: (body.state?.trim() || '').toUpperCase().slice(0, 2),
      phone: body.phone?.trim() || '',
      email: body.email?.trim() || normalizedAdminEmail,
      responsibleName: body.responsibleName?.trim() || body.adminName?.trim() || '',
      logoUrl: sanitizeHttpUrl(body.logoUrl),
      primaryColor: sanitizeHexColor(body.primaryColor, '#2563EB'),
      status,
      planId: plan.id,
      planName: plan.name,
      monthlyValue,
      billingDueDay,
      trialDays,
      trialEndsAt: trialDays > 0 ? trialEndsDate.toISOString().slice(0, 10) : null,
      subscriptionStartedAt: body.subscriptionStartedAt?.slice(0, 10) || today,
      subscriptionExpiresAt: body.subscriptionExpiresAt?.slice(0, 10) || defaultExp.toISOString().slice(0, 10),
      paymentStatus: (body.paymentStatus as PaymentStatus) || (trialDays > 0 ? 'isento' : 'pendente'),
      plannedAlertDays: [7, 1, 0],
      preventiveMergeWindowDays: 7,
      retentionDays: 90,
      onboardingCompleted: false,
      onboardingStep: 1,
      // Aprendizado nasce DESATIVADO; só o Dono ativa depois, por empresa.
      learningEnabled: false,
      accessCode,
      operatorBlocks: {},
      operatorNotice: '',
      operatorWeeklyGoal: 0,
      active: status === 'ativa' || status === 'em_teste',
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.companies.push(company);

    // Criar automaticamente o primeiro Administrador da empresa cliente
    const adminProf = db.profiles.find((p) => p.slug === 'admin')!;
    const newUserId = nextId(db.users);
    const adminName = body.adminName?.trim() || body.responsibleName?.trim() || `Admin ${company.name}`;
    const hasInitialPassword = Boolean(body.adminPassword && body.adminPassword.trim().length >= 6);
    db.users.push({
      id: newUserId,
      companyId: id,
      profileId: adminProf.id,
      isSuperAdmin: false,
      name: adminName,
      email: normalizedAdminEmail,
      passwordHash: hasInitialPassword ? hashPassword(body.adminPassword!.trim()) : '',
      username: normalizedAdminEmail.split('@')[0],
      featurePermissions: {},
      unitIds: [],
      department: 'Administração',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: new Date().toISOString(),
      deletedAt: null,
    });

    // Gerar link de ativação seguro (SHA-256) para entrega direta ao cliente (sem e-mail SMTP)
    const rawToken = crypto.randomBytes(32).toString('hex');
    const inviteExpires = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
    db.passwordInviteTokens.push({
      id: nextId(db.passwordInviteTokens),
      companyId: id,
      userId: newUserId,
      email: normalizedAdminEmail,
      tokenHash: hashInviteToken(rawToken),
      expiresAt: inviteExpires,
      usedAt: null,
      createdAt: new Date().toISOString(),
    });
    const setupUrl = `${getAppUrl(req)}/?setupToken=${rawToken}`;

    if (company.status === 'ativa') {
      ensureInvoiceForMonth(db, company, today.slice(0, 7));
    }

    // Notificação interna exclusiva do Dono
    addNotificationIfUnique(db, {
      companyId: 0,
      type: 'nova_empresa',
      severity: 'info',
      title: `Nova empresa cadastrada · ${company.name}`,
      message: `${company.name} (${company.cnpj}) foi criada no plano ${plan.name} (R$ ${monthlyValue.toFixed(2).replace('.', ',')}/mês).`,
      moduleLink: 'empresas',
      targetEntityId: id,
      assetTag: company.name,
      assetName: plan.name,
      superAdminOnly: true,
      readByUserIds: [],
      dedupeKey: `owner:nova_empresa:${id}`,
      createdAt: new Date().toISOString(),
    });

    appendAudit(
      req.auth!.user,
      'companies',
      id,
      'create',
      `Empresa cliente ${company.name} (${company.cnpj}) criada no plano ${plan.name} com admin ${normalizedAdminEmail}`,
      null,
      { id, name: company.name, plan: plan.name, monthlyValue, adminEmail: normalizedAdminEmail },
      0,
    );
    saveDb();

    res.status(201).json({
      company: sanitizeCompanyForClient(company, db),
      inviteUrl: setupUrl,
      initialPasswordDefined: hasInitialPassword,
    });
  });

  router.put('/companies/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const company = db.companies.find((c) => c.id === id && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    const body = req.body as Partial<Company>;
    if (body.razaoSocial !== undefined) company.razaoSocial = body.razaoSocial.trim();
    if (body.name !== undefined) company.name = body.name.trim();
    if (body.cnpj !== undefined) company.cnpj = body.cnpj.trim();
    if (body.address !== undefined) company.address = body.address.trim();
    if (body.city !== undefined) company.city = body.city.trim();
    if (body.state !== undefined) company.state = body.state.trim().toUpperCase().slice(0, 2);
    if (body.phone !== undefined) company.phone = body.phone.trim();
    if (body.email !== undefined) company.email = body.email.trim();
    if (body.responsibleName !== undefined) company.responsibleName = body.responsibleName.trim();
    if (body.logoUrl !== undefined) company.logoUrl = sanitizeHttpUrl(body.logoUrl);
    if (body.primaryColor !== undefined) company.primaryColor = sanitizeHexColor(body.primaryColor, company.primaryColor);
    if (body.planId !== undefined) {
      const plan = db.subscriptionPlans.find((p) => p.id === Number(body.planId));
      if (plan) {
        company.planId = plan.id;
        company.planName = plan.name;
      }
    }
    if (body.monthlyValue !== undefined) company.monthlyValue = Math.max(0, Number(body.monthlyValue));
    if (body.billingDueDay !== undefined) company.billingDueDay = Math.max(1, Math.min(28, Math.trunc(Number(body.billingDueDay))));
    if (body.trialDays !== undefined) company.trialDays = Math.max(0, Math.trunc(Number(body.trialDays)));
    if (body.trialEndsAt !== undefined) company.trialEndsAt = body.trialEndsAt ? body.trialEndsAt.slice(0, 10) : null;
    if (body.status !== undefined) {
      company.status = body.status;
      company.active = body.status === 'ativa' || body.status === 'em_teste';
    }
    if (body.subscriptionStartedAt !== undefined) company.subscriptionStartedAt = body.subscriptionStartedAt.slice(0, 10);
    if (body.subscriptionExpiresAt !== undefined) company.subscriptionExpiresAt = body.subscriptionExpiresAt.slice(0, 10);
    if (body.paymentStatus !== undefined) company.paymentStatus = body.paymentStatus;
    // Só o Dono (esta rota é requireSuperAdmin) liga/desliga o aprendizado.
    if (body.learningEnabled !== undefined) company.learningEnabled = body.learningEnabled === true;
    if (body.accessCode !== undefined) {
      const nextCode = normalizeCompanyCode(String(body.accessCode));
      if (nextCode && !db.companies.some((c) => c.id !== company.id && !c.deletedAt
        && normalizeCompanyCode(c.accessCode || '') === nextCode)) {
        company.accessCode = nextCode;
      }
    }

    appendAudit(req.auth!.user, 'companies', id, 'update', `Empresa ${company.name} atualizada`, null, null, 0);
    saveDb();
    res.json({ company: sanitizeCompanyForClient(company, db) });
  });

  router.patch('/companies/:id/status', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const company = db.companies.find((c) => c.id === id && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    const { status } = req.body as { status?: CompanyStatus };
    if (!status || !['ativa', 'em_teste', 'suspensa', 'cancelada', 'inadimplente'].includes(status)) {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }
    company.status = status;
    company.active = status === 'ativa' || status === 'em_teste';
    appendAudit(req.auth!.user, 'companies', id, 'status', `Status da empresa ${company.name} alterado para ${status}`, null, null, 0);
    saveDb();
    res.json({ company: sanitizeCompanyForClient(company, db) });
  });

  router.delete('/companies/:id', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const company = db.companies.find((c) => c.id === id && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    company.deletedAt = new Date().toISOString();
    company.status = 'cancelada';
    company.active = false;
    appendAudit(req.auth!.user, 'companies', id, 'delete', `Empresa ${company.name} excluída logicamente`, null, null, 0);
    saveDb();
    res.json({ ok: true });
  });

  // Onboarding passo a passo da empresa nova
  router.get('/onboarding/status', (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    res.json({
      onboardingCompleted: company.onboardingCompleted,
      onboardingStep: company.onboardingStep,
      counts: {
        areas: db.areas.filter((a) => !a.deletedAt && a.companyId === companyId).length,
        equipmentTypes: db.equipmentTypes.filter((t) => !t.deletedAt && t.companyId === companyId).length,
        assets: db.assets.filter((a) => !a.deletedAt && a.companyId === companyId && a.hierarchyLevel === 'maquina').length,
        technicians: db.technicians.filter((t) => !t.deletedAt && t.companyId === companyId).length,
        preventivePlans: db.preventivePlans.filter((p) => !p.deletedAt && p.companyId === companyId).length,
      },
    });
  });

  router.patch('/onboarding/progress', (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    const { step, completed } = req.body as { step?: number; completed?: boolean };
    if (step !== undefined) company.onboardingStep = Math.max(1, Math.min(5, Math.trunc(Number(step))));
    if (completed !== undefined) company.onboardingCompleted = Boolean(completed);
    appendAudit(req.auth!.user, 'companies', companyId, 'update', `Onboarding atualizado: passo ${company.onboardingStep}${company.onboardingCompleted ? ' (concluído)' : ''}`, null, null, companyId);
    saveDb();
    res.json({ onboardingCompleted: company.onboardingCompleted, onboardingStep: company.onboardingStep });
  });

  // =========================================================================
  // 0.3 APRENDIZADO (DESATIVADO por padrão; só o Dono ativa por empresa)
  // Desativado: endpoints respondem 404 e nenhum cálculo é executado.
  // =========================================================================
  router.patch('/companies/:id/learning', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const company = db.companies.find((c) => c.id === id && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa não encontrada.' });
      return;
    }
    const { enabled } = req.body as { enabled?: boolean };
    if (typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'Informe enabled (true/false).' });
      return;
    }
    company.learningEnabled = enabled;
    appendAudit(
      req.auth!.user, 'companies', id, 'update',
      `Aprendizado ${enabled ? 'ATIVADO' : 'DESATIVADO'} para a empresa ${company.name} pelo Dono do Sistema`,
      null, null, 0,
    );
    saveDb();
    res.json({ company: sanitizeCompanyForClient(company, db) });
  });

  // Gate: sem a flag da empresa, o recurso "não existe" (404, sem cálculo).
  function learningGate(req: AuthedRequest, res: express.Response) {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId && !c.deletedAt);
    if (!company || !isLearningEnabled(company)) {
      res.status(404).json({ error: 'Recurso não disponível.' });
      return null;
    }
    return { db, companyId, company };
  }

  function canDecideLearning(req: AuthedRequest): boolean {
    const { user, effectiveProfile } = req.auth!;
    return (
      Boolean(user.isSuperAdmin) ||
      ['admin', 'gestor', 'pcm'].includes(effectiveProfile.slug) ||
      Boolean(effectiveProfile.permissions.indicadores?.edit)
    );
  }

  router.get('/learning/overview', requirePermission('indicadores', 'view'), (req: AuthedRequest, res) => {
    const gate = learningGate(req, res);
    if (!gate) return;
    const { db, companyId } = gate;
    const now = nowInSaoPaulo();
    const { risks, insufficient } = computeFailureRisks(db, companyId, now);
    const intervalAnalyses = analyzePreventiveIntervals(db, companyId, now);
    const suggestions = db.learningSuggestions
      .filter((s) => s.companyId === companyId && !s.deletedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    res.json({
      enabled: true,
      risks,
      insufficient,
      intervalAnalyses,
      pending: suggestions.filter((s) => s.status === 'pendente'),
      decisions: suggestions.filter((s) => s.status !== 'pendente'),
      // Estudo público/sintético, separado do histórico da empresa: só aparece
      // com o aprendizado ativado pelo dono e não alimenta decisões reais.
      publicStudy: publicStudyOverview(),
      disclaimer:
        'Sugestões estatísticas sobre o histórico da própria empresa. Não é previsão garantida: ' +
        'toda ação depende de aprovação humana registrada.',
    });
  });

  router.post('/learning/refresh', requirePermission('indicadores', 'view'), (req: AuthedRequest, res) => {
    const gate = learningGate(req, res);
    if (!gate) return;
    const { db, companyId } = gate;
    if (!canDecideLearning(req)) {
      res.status(403).json({ error: 'Sem permissão para gerar sugestões de aprendizado.' });
      return;
    }
    const now = nowInSaoPaulo();
    const generated = buildPendingSuggestions(db, companyId, now);
    let created = 0;
    let updated = 0;
    for (const item of generated) {
      const existing = db.learningSuggestions.find(
        (s) => s.companyId === companyId && s.dedupeKey === item.dedupeKey && !s.deletedAt,
      );
      if (existing && existing.status !== 'pendente') continue; // decisão humana é respeitada
      if (existing) {
        Object.assign(existing, item, { updatedAt: now.toISOString() });
        updated += 1;
      } else {
        db.learningSuggestions.push({
          ...item,
          id: nextId(db.learningSuggestions),
          status: 'pendente',
          decidedByUserId: null,
          decidedByName: null,
          decidedAt: null,
          decisionNote: '',
          appliedAt: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          deletedAt: null,
        });
        created += 1;
      }
    }
    appendAudit(req.auth!.user, 'learning_suggestions', companyId, 'create',
      `Sugestões de aprendizado geradas: ${created} nova(s), ${updated} atualizada(s)`, null, null, companyId);
    saveDb();
    res.json({
      created,
      updated,
      pending: db.learningSuggestions.filter(
        (s) => s.companyId === companyId && !s.deletedAt && s.status === 'pendente',
      ),
    });
  });

  router.post('/learning/suggestions/:id/decision', requirePermission('indicadores', 'view'), (req: AuthedRequest, res) => {
    const gate = learningGate(req, res);
    if (!gate) return;
    const { db, companyId } = gate;
    const id = Number(req.params.id);
    const suggestion = db.learningSuggestions.find(
      (s) => s.id === id && s.companyId === companyId && !s.deletedAt,
    );
    if (!suggestion) {
      res.status(404).json({ error: 'Sugestão não encontrada.' });
      return;
    }
    if (suggestion.status !== 'pendente') {
      res.status(409).json({ error: 'Esta sugestão já foi decidida.' });
      return;
    }
    const { decision, note } = req.body as { decision?: string; note?: string };
    if (decision !== 'aceita' && decision !== 'recusada') {
      res.status(400).json({ error: 'Decisão inválida: use aceita ou recusada.' });
      return;
    }
    const { user, effectiveProfile } = req.auth!;
    const canDecide =
      suggestion.kind === 'causa_solucao'
        ? canDecideLearning(req) || Boolean(effectiveProfile.permissions.ordens_servico?.edit)
        : canDecideLearning(req);
    if (!canDecide) {
      res.status(403).json({ error: 'Sem permissão para decidir esta sugestão.' });
      return;
    }

    // Aplicar intervalo exige também permissão de editar preventivas.
    let applied: { previousIntervalDays: number; nextExecutionAt: string } | null = null;
    if (decision === 'aceita' && suggestion.kind === 'intervalo_preventivo') {
      if (!user.isSuperAdmin && !effectiveProfile.permissions.preventivas?.edit) {
        res.status(403).json({ error: 'Aplicar o novo intervalo exige permissão de editar Planejadas.' });
        return;
      }
      const plan = db.preventivePlans.find(
        (p) => p.id === suggestion.planId && p.companyId === companyId && !p.deletedAt,
      );
      if (!plan || !suggestion.suggestedIntervalDays) {
        res.status(404).json({ error: 'Plano preventivo da sugestão não encontrado.' });
        return;
      }
      applied = applyApprovedInterval(plan, suggestion.suggestedIntervalDays, dateOnlyInSaoPaulo());
      suggestion.appliedAt = nowInSaoPaulo().toISOString();
      syncAutomaticNotifications(db);
    }

    suggestion.status = decision;
    suggestion.decidedByUserId = user.id;
    suggestion.decidedByName = user.name;
    suggestion.decidedAt = nowInSaoPaulo().toISOString();
    suggestion.decisionNote = (note || '').trim().slice(0, 500);
    suggestion.updatedAt = suggestion.decidedAt;
    appendAudit(user, 'learning_suggestions', suggestion.id, 'update',
      `Sugestão de aprendizado ${decision}: ${suggestion.title}` +
        (applied ? ` (intervalo ${applied.previousIntervalDays}d -> ${suggestion.suggestedIntervalDays}d, próxima ${applied.nextExecutionAt})` : ''),
      null, null, companyId);
    saveDb();
    res.json({ suggestion, applied });
  });

  // Causa/solução para uma OS existente ou para asset+sintoma (solicitação/OS nova)
  router.get('/learning/similar-cases', requirePermission('ordens_servico', 'view'), (req: AuthedRequest, res) => {
    const gate = learningGate(req, res);
    if (!gate) return;
    const { db, companyId } = gate;
    const workOrderId = Number(req.query.workOrderId || 0);
    let assetId = Number(req.query.assetId || 0);
    let symptom = String(req.query.symptom || '');
    let description = String(req.query.description || '');
    if (workOrderId > 0) {
      const wo = db.workOrders.find((w) => w.id === workOrderId && w.companyId === companyId && !w.deletedAt);
      if (!wo) {
        res.status(404).json({ error: 'Ordem de serviço não encontrada.' });
        return;
      }
      assetId = wo.assetId;
      symptom = symptom || wo.symptom || '';
      description = description || wo.description || '';
    }
    if (!assetId) {
      res.status(400).json({ error: 'Informe workOrderId ou assetId.' });
      return;
    }
    const result = suggestCauseSolution(db, companyId, {
      assetId, symptom, description,
      excludeWorkOrderId: workOrderId > 0 ? workOrderId : undefined,
    });
    res.json(result);
  });

  // Registrar aceite/recusa de uma sugestão de causa mostrada na OS/solicitação
  router.post('/learning/cause-decision', requirePermission('ordens_servico', 'view'), (req: AuthedRequest, res) => {
    const gate = learningGate(req, res);
    if (!gate) return;
    const { db, companyId } = gate;
    const { user, effectiveProfile } = req.auth!;
    if (!canDecideLearning(req) && !effectiveProfile.permissions.ordens_servico?.edit) {
      res.status(403).json({ error: 'Sem permissão para registrar esta decisão.' });
      return;
    }
    const body = req.body as {
      workOrderId?: number; assetId?: number; cause?: string; action?: string;
      decision?: string; note?: string; similarCount?: number;
    };
    if (!body.cause?.trim() || (body.decision !== 'aceita' && body.decision !== 'recusada')) {
      res.status(400).json({ error: 'Informe causa e decisão (aceita/recusada).' });
      return;
    }
    const wo = body.workOrderId
      ? db.workOrders.find((w) => w.id === body.workOrderId && w.companyId === companyId && !w.deletedAt)
      : undefined;
    const assetId = wo?.assetId || Number(body.assetId || 0) || null;
    const asset = assetId ? db.assets.find((a) => a.id === assetId && a.companyId === companyId) : undefined;
    const nowIso = nowInSaoPaulo().toISOString();
    const suggestion = {
      id: nextId(db.learningSuggestions),
      companyId,
      kind: 'causa_solucao' as const,
      dedupeKey: `causa:${wo?.id || assetId || 0}:${body.cause.trim().toLowerCase()}:${nowIso}`,
      assetId,
      assetTag: asset?.tag || null,
      assetName: asset?.name || null,
      workOrderId: wo?.id || null,
      workOrderCode: wo?.code || null,
      title: `Causa sugerida${wo ? ` para ${wo.code}` : ''}: ${body.cause.trim()}`,
      summary: body.action?.trim() ? `Ação que resolveu em casos semelhantes: ${body.action.trim()}` : '',
      explanation: [`Base: ${body.similarCount ?? 0} caso(s) semelhante(s) no histórico da empresa.`],
      factors: [],
      confidence: 'media' as const,
      confidenceReason: 'Confiança conforme casos semelhantes exibidos na tela da OS.',
      dataUsed: ['OS concluídas semelhantes da própria empresa'],
      suggestedAction: body.action?.trim() || '',
      status: body.decision as 'aceita' | 'recusada',
      decidedByUserId: user.id,
      decidedByName: user.name,
      decidedAt: nowIso,
      decisionNote: (body.note || '').trim().slice(0, 500),
      appliedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    };
    db.learningSuggestions.push(suggestion);
    appendAudit(user, 'learning_suggestions', suggestion.id, 'create',
      `Sugestão de causa ${body.decision}: ${suggestion.title}`, null, null, companyId);
    saveDb();
    res.status(201).json({ suggestion });
  });

  // =========================================================================
  // 1. DASHBOARD EXECUTIVO & OPERACIONAL
  // =========================================================================
  router.get(
    '/dashboard',
    requirePermission('dashboard', 'view'),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const companyId = getTenantId(req);
      const company = db.companies.find((c) => c.id === companyId);
      const now = nowInSaoPaulo();
      const assets = getActiveAssets(db, companyId);
      const orders = getActiveOrders(db, companyId);
      const parts = getActiveParts(db, companyId);
      const plans = db.preventivePlans.filter(
        (p) => !p.deletedAt && p.active && p.companyId === companyId,
      );

      const openOrders = orders.filter(
        (w) => w.status !== 'concluida' && w.status !== 'cancelada',
      );
      const overdueOrders = openOrders.filter((w) => new Date(w.dueDate) < now);

      const weekAhead = new Date(now);
      weekAhead.setUTCDate(weekAhead.getUTCDate() + 7);
      const weeklyPreventives = plans.filter((p) => {
        const d = new Date(p.nextExecutionAt);
        return d <= weekAhead;
      });

      const stoppedMachinesNow = assets.filter(
        (a) =>
          a.hierarchyLevel === 'maquina' &&
          (a.status === 'parado' || a.status === 'em_manutencao'),
      );

      // Custo do mês corrente (Dez/2026 ou últimos 30 dias)
      const thirtyDaysAgo = new Date(now);
      thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);
      const monthlyCost = round2(
        orders
          .filter((w) => new Date(w.openedAt) >= thirtyDaysAgo && w.status !== 'cancelada')
          .reduce((sum, w) => sum + Number(w.totalCost || 0), 0),
      );

      const totalOperatingHours = assets
        .filter((a) => a.hierarchyLevel === 'maquina')
        .reduce((sum, a) => sum + Number(a.operatingHours || 0), 0);

      const indicators = calculateReliabilityMetrics(
        orders,
        plans,
        Math.max(1200, totalOperatingHours * 0.08),
        now,
      );

      // Gráficos
      const typeLabels: Record<string, string> = {
        corretiva_emergencial: 'Corretiva Emerg.',
        corretiva_planejada: 'Corretiva Plan.',
        preventiva: 'Preventiva',
        preditiva: 'Preditiva',
        inspecao: 'Inspeção',
        melhoria: 'Melhoria',
        parada_programada: 'Parada Prog.',
      };
      const ordersByTypeMap = new Map<string, number>();
      for (const w of orders) {
        ordersByTypeMap.set(w.orderType, (ordersByTypeMap.get(w.orderType) || 0) + 1);
      }
      const ordersByType = Array.from(ordersByTypeMap.entries()).map(([key, count]) => ({
        key,
        label: typeLabels[key] || key,
        count,
      }));

      const statusLabels: Record<string, string> = {
        aberta: 'Aberta',
        planejada: 'Planejada',
        programada: 'Programada',
        em_execucao: 'Em Execução',
        pausada: 'Pausada',
        aguardando_peca: 'Aguard. Peça',
        aguardando_terceiro: 'Aguard. Terceiro',
        aguardando_parecer: 'Aguard. Parecer',
        concluida: 'Concluída',
        cancelada: 'Cancelada',
      };
      const ordersByStatusMap = new Map<string, number>();
      for (const w of orders) {
        ordersByStatusMap.set(w.status, (ordersByStatusMap.get(w.status) || 0) + 1);
      }
      const ordersByStatus = Array.from(ordersByStatusMap.entries()).map(([key, count]) => ({
        key,
        label: statusLabels[key] || key,
        count,
      }));

      // Pareto de falhas
      const failureMap = new Map<string, number>();
      for (const w of orders) {
        if (
          w.orderType === 'corretiva_emergencial' ||
          w.orderType === 'corretiva_planejada'
        ) {
          const fm = w.failureMode || 'Outros';
          failureMap.set(fm, (failureMap.get(fm) || 0) + 1);
        }
      }
      const failureSorted = Array.from(failureMap.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count);
      const totalFailures = failureSorted.reduce((s, f) => s + f.count, 0) || 1;
      let cumFail = 0;
      const failurePareto = failureSorted.map((f) => {
        cumFail += f.count;
        return {
          ...f,
          cumulativePercent: round2((cumFail / totalFailures) * 100),
        };
      });

      // Custo por área
      const costByArea = db.areas
        .filter((a) => !a.deletedAt && a.companyId === companyId)
        .map((area) => {
          const areaAssetIds = new Set(
            assets.filter((as) => as.areaId === area.id).map((as) => as.id),
          );
          const areaOrders = orders.filter(
            (w) => areaAssetIds.has(w.assetId) && w.status !== 'cancelada',
          );
          const totalCost = round2(
            areaOrders.reduce((s, w) => s + Number(w.totalCost || 0), 0),
          );
          const laborCost = round2(
            areaOrders.reduce((s, w) => s + Number(w.laborCost || 0), 0),
          );
          const partsCost = round2(
            areaOrders.reduce((s, w) => s + Number(w.partsCost || 0), 0),
          );
          return {
            areaId: area.id,
            areaName: area.name,
            totalCost,
            laborCost,
            partsCost,
            ordersCount: areaOrders.length,
          };
        });

      // Evolução mensal (últimos 6 meses)
      const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const monthlyTrend: Array<{
        key: string;
        label: string;
        breakdowns: number;
        preventives: number;
        totalCost: number;
      }> = [];
      for (let mOffset = 5; mOffset >= 0; mOffset--) {
        const d = new Date(now);
        d.setUTCMonth(d.getUTCMonth() - mOffset);
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth();
        const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
        const monthOrders = orders.filter((w) => w.openedAt.startsWith(ym));
        monthlyTrend.push({
          key: ym,
          label: `${monthNames[m]}/${String(y).slice(2)}`,
          breakdowns: monthOrders.filter(
            (w) =>
              w.orderType === 'corretiva_emergencial' ||
              w.orderType === 'corretiva_planejada',
          ).length,
          preventives: monthOrders.filter((w) => w.orderType === 'preventiva').length,
          totalCost: round2(
            monthOrders.reduce((s, w) => s + Number(w.totalCost || 0), 0),
          ),
        });
      }

      // Bad actors (equipamentos críticos que mais param e mais custam)
      const badActors = assets
        .filter((a) => a.hierarchyLevel === 'maquina')
        .map((asset) => {
          const assetOrders = orders.filter(
            (w) => w.assetId === asset.id && w.status !== 'cancelada',
          );
          const failuresCount = assetOrders.filter(
            (w) =>
              w.orderType === 'corretiva_emergencial' ||
              w.orderType === 'corretiva_planejada',
          ).length;
          const totalDowntime = round2(
            assetOrders.reduce((s, w) => s + Number(w.downtimeHours || 0), 0),
          );
          const totalCost = round2(
            assetOrders.reduce((s, w) => s + Number(w.totalCost || 0), 0),
          );
          const area = db.areas.find((ar) => ar.id === asset.areaId);
          return {
            id: asset.id,
            tag: asset.tag,
            name: asset.name,
            areaName: area?.name || '—',
            status: asset.status,
            criticality: asset.criticality,
            failuresCount,
            totalDowntime,
            totalCost,
          };
        })
        .sort((a, b) => b.totalCost + b.totalDowntime * 250 - (a.totalCost + a.totalDowntime * 250))
        .slice(0, 6);

      // Alertas reais
      const duePreventives = plans
        .filter((p) => new Date(p.nextExecutionAt) <= weekAhead)
        .map((p) => {
          const asset = assets.find((a) => a.id === p.assetId);
          const isOverdue = new Date(p.nextExecutionAt) < now;
          return {
            id: p.id,
            code: p.code,
            title: p.title,
            assetTag: asset?.tag || '—',
            nextExecutionAt: p.nextExecutionAt,
            isOverdue,
          };
        });

      const belowMinParts = parts
        .filter((p) => p.balance <= p.minStock)
        .map((p) => ({
          id: p.id,
          code: p.code,
          description: p.description,
          balance: p.balance,
          minStock: p.minStock,
          unit: p.unit,
        }));

      const thirtyDaysAhead = new Date(now);
      thirtyDaysAhead.setUTCDate(thirtyDaysAhead.getUTCDate() + 30);
      const companyTechIds = new Set(
        db.technicians
          .filter((t) => !t.deletedAt && t.companyId === companyId)
          .map((t) => t.id),
      );
      const expiringCertifications = db.technicianCertifications
        .filter(
          (c) =>
            !c.deletedAt &&
            companyTechIds.has(c.technicianId) &&
            new Date(c.expiresAt) <= thirtyDaysAhead,
        )
        .map((c) => {
          const tech = db.technicians.find(
            (t) => t.id === c.technicianId && t.companyId === companyId,
          );
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            technicianName: tech?.name || '—',
            expiresAt: c.expiresAt,
            expired: new Date(c.expiresAt) < now,
          };
        });

      const unassignedOrders = openOrders
        .filter((w) => !w.responsibleId)
        .map((w) => {
          const asset = assets.find((a) => a.id === w.assetId);
          return {
            id: w.id,
            code: w.code,
            description: w.description,
            assetTag: asset?.tag || '—',
            priority: w.priority,
          };
        });

      const mergeGroups = detectUpcomingMergeGroups(
        plans,
        assets,
        company?.preventiveMergeWindowDays ?? 7,
        (db.dismissedMergePairs || []).filter((d) => d.companyId === companyId),
        now,
      );

      res.json({
        cards: {
          openOrders: openOrders.length,
          overdueOrders: overdueOrders.length,
          weeklyPreventives: weeklyPreventives.length,
          stoppedMachinesNow: stoppedMachinesNow.length,
          monthlyCost,
          backlogHours: indicators.backlogHours,
        },
        charts: {
          ordersByType,
          ordersByStatus,
          failurePareto,
          costByArea,
          monthlyTrend,
        },
        indicators,
        badActors,
        mergeGroups,
        alerts: {
          duePreventives,
          belowMinParts,
          expiringCertifications,
          unassignedOrders,
        },
      });
    },
  );

  // =========================================================================
  // 2. TIPOS DE EQUIPAMENTO & ATIVOS / EQUIPAMENTOS
  // =========================================================================
  router.get('/equipment-types', requirePermission('ativos', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const list = db.equipmentTypes
      .filter((t) => !t.deletedAt && t.companyId === companyId)
      .map((t) => ({
        ...t,
        assetsCount: db.assets.filter(
          (a) => !a.deletedAt && a.companyId === companyId && a.equipmentTypeId === t.id,
        ).length,
      }));
    res.json({ equipmentTypes: list });
  });

  router.post('/equipment-types', requirePermission('ativos', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const body = req.body as Partial<EquipmentType>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Nome do tipo de equipamento é obrigatório.' });
      return;
    }
    const id = nextId(db.equipmentTypes);
    const created: EquipmentType = {
      id,
      companyId,
      name: body.name.trim(),
      description: body.description?.trim() || '',
      icon: body.icon?.trim() || 'wrench',
      color: sanitizeHexColor(body.color, '#2563EB'),
      customFields: Array.isArray(body.customFields) ? body.customFields : [],
      defaultPlans: Array.isArray(body.defaultPlans) ? body.defaultPlans : [],
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.equipmentTypes.push(created);
    appendAudit(req.auth!.user, 'equipment_types', id, 'create', `Tipo de equipamento ${created.name} criado`);
    saveDb();
    res.status(201).json({ equipmentType: created });
  });

  router.put('/equipment-types/:id', requirePermission('ativos', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const typeItem = db.equipmentTypes.find((t) => t.id === id && !t.deletedAt && t.companyId === companyId);
    if (!typeItem) {
      res.status(404).json({ error: 'Tipo de equipamento não encontrado.' });
      return;
    }
    const body = req.body as Partial<EquipmentType>;
    if (body.name !== undefined) typeItem.name = body.name.trim();
    if (body.description !== undefined) typeItem.description = body.description.trim();
    if (body.icon !== undefined) typeItem.icon = body.icon.trim();
    if (body.color !== undefined) typeItem.color = sanitizeHexColor(body.color, typeItem.color);
    if (Array.isArray(body.customFields)) typeItem.customFields = body.customFields;
    if (Array.isArray(body.defaultPlans)) typeItem.defaultPlans = body.defaultPlans;

    appendAudit(req.auth!.user, 'equipment_types', id, 'update', `Tipo de equipamento ${typeItem.name} atualizado`);
    saveDb();
    res.json({ equipmentType: typeItem });
  });

  router.delete('/equipment-types/:id', requirePermission('ativos', 'delete'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const typeItem = db.equipmentTypes.find((t) => t.id === id && !t.deletedAt && t.companyId === companyId);
    if (!typeItem) {
      res.status(404).json({ error: 'Tipo de equipamento não encontrado.' });
      return;
    }
    typeItem.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'equipment_types', id, 'delete', `Tipo de equipamento ${typeItem.name} excluído`);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/assets', requirePermission('ativos', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const assets = getActiveAssets(db, companyId);
    const orders = getActiveOrders(db, companyId);
    const eqTypes = db.equipmentTypes.filter((t) => !t.deletedAt && t.companyId === companyId);
    const { areaId, status, criticality, level, equipmentTypeId, search } = req.query as Record<string, string>;

    const enriched = assets
      .filter((a) => {
        if (areaId && Number(areaId) !== a.areaId) return false;
        if (status && status !== a.status) return false;
        if (criticality && criticality !== a.criticality) return false;
        if (level && level !== a.hierarchyLevel) return false;
        if (equipmentTypeId && Number(equipmentTypeId) !== a.equipmentTypeId) return false;
        if (search) {
          const q = search.toLowerCase();
          if (
            !a.tag.toLowerCase().includes(q) &&
            !a.name.toLowerCase().includes(q) &&
            !a.manufacturer.toLowerCase().includes(q) &&
            !a.model.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .map((a) => {
        const area = db.areas.find((ar) => ar.id === a.areaId);
        const cc = db.costCenters.find((c) => c.id === a.costCenterId);
        const parent = assets.find((p) => p.id === a.parentId);
        const resp = db.users.find((u) => u.id === a.responsibleId);
        const eqType = eqTypes.find((t) => t.id === a.equipmentTypeId);
        const assetOrders = orders.filter((w) => w.assetId === a.id && w.status !== 'cancelada');
        const totalCost = round2(assetOrders.reduce((s, w) => s + w.totalCost, 0));
        return {
          ...a,
          areaName: area?.name || 'Planta Geral',
          costCenterName: cc ? `${cc.code} · ${cc.name}` : '—',
          parentTag: parent?.tag || null,
          parentName: parent?.name || null,
          responsibleName: resp?.name || '—',
          equipmentTypeName: eqType?.name || 'Não classificado',
          equipmentTypeColor: eqType?.color || '#64748B',
          equipmentTypeIcon: eqType?.icon || 'wrench',
          ordersCount: assetOrders.length,
          totalCost,
        };
      });

    res.json({
      assets: enriched,
      equipmentTypes: eqTypes,
      areas: db.areas.filter((a) => !a.deletedAt && a.companyId === companyId),
      costCenters: db.costCenters.filter((c) => !c.deletedAt && c.companyId === companyId),
      users: db.users.filter((u) => !u.deletedAt && u.companyId === companyId).map((u) => sanitizeUser(u)),
    });
  });

  router.get('/assets/:id/dossier', requirePermission('ativos', 'view'), async (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const asset = db.assets.find((a) => a.id === id && !a.deletedAt && a.companyId === companyId);
    if (!asset) {
      res.status(404).json({ error: 'Equipamento não encontrado.' });
      return;
    }

    const orders = getActiveOrders(db, companyId).filter((w) => w.assetId === id);
    const plans = db.preventivePlans.filter((p) => !p.deletedAt && p.companyId === companyId && p.assetId === id);
    const docs = db.assetDocuments.filter((d) => !d.deletedAt && d.assetId === id);
    const spareLinks = db.assetSpareParts
      .filter((sp) => sp.assetId === id)
      .map((sp) => {
        const part = db.parts.find((p) => p.id === sp.partId && !p.deletedAt && p.companyId === companyId);
        return part ? { ...sp, part } : null;
      })
      .filter(Boolean);

    const children = getActiveAssets(db, companyId).filter((a) => a.parentId === id);
    const area = db.areas.find((a) => a.id === asset.areaId);
    const cc = db.costCenters.find((c) => c.id === asset.costCenterId);
    const resp = db.users.find((u) => u.id === asset.responsibleId);
    const eqType = db.equipmentTypes.find((t) => t.id === asset.equipmentTypeId && !t.deletedAt);

    const metrics = calculateReliabilityMetrics(
      orders,
      plans,
      Math.max(200, asset.operatingHours || 500),
      nowInSaoPaulo(),
    );

    const totalCost = round2(orders.reduce((s, w) => s + w.totalCost, 0));
    const totalDowntime = round2(orders.reduce((s, w) => s + w.downtimeHours, 0));

    const company = db.companies.find((c) => c.id === companyId);
    const qrCodePayload = `disponzo://asset/${normalizeCompanyCode(company?.accessCode || String(companyId))}/${asset.tag}`;
    let qrSvg = '';
    try {
      qrSvg = await QRCode.toString(qrCodePayload, {
        type: 'svg',
        margin: 1,
        width: 180,
      });
    } catch {
      qrSvg = '';
    }

    res.json({
      asset: {
        ...asset,
        qrCodePayload,
        areaName: area?.name || 'Planta Geral',
        costCenterName: cc ? `${cc.code} · ${cc.name}` : '—',
        responsibleName: resp?.name || '—',
        equipmentTypeName: eqType?.name || 'Não classificado',
        equipmentTypeColor: eqType?.color || '#64748B',
        equipmentTypeFields: eqType?.customFields || [],
      },
      qrSvg,
      qrCodePayload,
      children,
      documents: docs,
      spareParts: spareLinks,
      workOrders: orders.sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
      preventivePlans: plans,
      metrics,
      totalCost,
      totalDowntime,
    });
  });

  router.post('/assets', requirePermission('ativos', 'create'), requireFeature('equipamentos'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    const plan = company ? db.subscriptionPlans.find((p) => p.id === company.planId) : undefined;
    const body = req.body as Partial<Asset> & { applyDefaultPlans?: boolean };
    if (!body.tag?.trim() || !body.name?.trim()) {
      res.status(400).json({ error: 'TAG e Nome do equipamento são obrigatórios.' });
      return;
    }

    // Respeitar limite de equipamentos do plano da empresa
    const level = body.hierarchyLevel || 'maquina';
    if (level === 'maquina' && plan) {
      const currentCount = db.assets.filter(
        (a) => !a.deletedAt && a.companyId === companyId && a.hierarchyLevel === 'maquina',
      ).length;
      if (currentCount >= plan.maxEquipment) {
        res.status(403).json({
          error: `Limite de equipamentos do plano ${plan.name} atingido (${plan.maxEquipment}). Solicite upgrade de plano.`,
        });
        return;
      }
    }

    const duplicate = db.assets.find(
      (a) => !a.deletedAt && a.companyId === companyId && a.tag.toUpperCase() === body.tag!.trim().toUpperCase(),
    );
    if (duplicate) {
      res.status(400).json({ error: `Já existe um equipamento ativo com a TAG ${duplicate.tag}.` });
      return;
    }

    const id = nextId(db.assets);
    const tag = body.tag.trim().toUpperCase();
    const created: Asset = {
      id,
      companyId,
      equipmentTypeId: body.equipmentTypeId ? Number(body.equipmentTypeId) : null,
      parentId: body.parentId ?? null,
      areaId: body.areaId ?? null,
      costCenterId: body.costCenterId ?? null,
      responsibleId: body.responsibleId ?? req.auth!.user.id,
      hierarchyLevel: level,
      tag,
      name: body.name.trim(),
      manufacturer: body.manufacturer?.trim() || '',
      model: body.model?.trim() || '',
      serialNumber: body.serialNumber?.trim() || '',
      year: Number(body.year || 2026),
      location: body.location?.trim() || '',
      criticality: body.criticality || 'B',
      status: body.status || 'operando',
      operatingHours: Number(body.operatingHours || 0),
      acquisitionValue: Number(body.acquisitionValue || 0),
      technicalSpecs: body.technicalSpecs || {},
      unitId: body.unitId ? Number(body.unitId) : null,
      hourMeter: body.hourMeter !== undefined ? Number(body.hourMeter) : Number(body.operatingHours || 0),
      warrantyUntil: body.warrantyUntil ?? null,
      qrCodePayload: `disponzo://asset/${normalizeCompanyCode(company?.accessCode || String(companyId))}/${tag}`,
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.assets.push(created);

    // Se usuário aceitou aplicar os planos padrão do tipo de equipamento, cria automaticamente
    const createdPlans: PreventivePlan[] = [];
    if (body.applyDefaultPlans && created.equipmentTypeId) {
      const eqType = db.equipmentTypes.find(
        (t) => t.id === created.equipmentTypeId && !t.deletedAt && t.companyId === companyId,
      );
      if (eqType && Array.isArray(eqType.defaultPlans)) {
        const todayStr = dateOnlyInSaoPaulo();
        for (const tpl of eqType.defaultPlans) {
          const pId = nextId(db.preventivePlans);
          const pCode = `PREV-${String(pId).padStart(3, '0')}`;
          const newPlan: PreventivePlan = {
            id: pId,
            companyId,
            code: pCode,
            assetId: id,
            responsibleId: null,
            teamName: 'Equipe Preventiva',
            title: `${tpl.title} — ${created.tag}`,
            routeType: tpl.routeType || 'preventiva',
            frequencyKind: tpl.frequencyKind || 'mensal',
            frequencyType: tpl.frequencyKind === 'horas' ? 'horas' : 'dias',
            intervalValue: Number(tpl.intervalValue || 30),
            leadDays: 5,
            estimatedHours: Number(tpl.estimatedHours || 2),
            firstExecutionAt: todayStr,
            lastExecutionAt: null,
            nextExecutionAt: todayStr,
            rescheduleBase: 'programada',
            tasks: [...(tpl.tasks || [])],
            plannedParts: [...(tpl.plannedParts || [])],
            active: true,
            deletedAt: null,
          };
          db.preventivePlans.push(newPlan);
          createdPlans.push(newPlan);
        }
      }
    }

    appendAudit(
      req.auth!.user,
      'assets',
      id,
      'create',
      `Equipamento ${tag} criado${createdPlans.length ? ` com ${createdPlans.length} plano(s) padrão` : ''}`,
      null,
      created,
    );
    saveDb();
    res.status(201).json({ asset: created, createdPlans });
  });

  router.put('/assets/:id', requirePermission('ativos', 'edit'), requireFeature('equipamentos'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const asset = db.assets.find((a) => a.id === id && !a.deletedAt && a.companyId === companyId);
    if (!asset) {
      res.status(404).json({ error: 'Equipamento não encontrado.' });
      return;
    }
    const before = { ...asset };
    const body = req.body as Partial<Asset>;
    if (body.name !== undefined) asset.name = body.name.trim();
    if (body.tag !== undefined) asset.tag = body.tag.trim().toUpperCase();
    if (body.equipmentTypeId !== undefined) asset.equipmentTypeId = body.equipmentTypeId ? Number(body.equipmentTypeId) : null;
    if (body.technicalSpecs !== undefined) asset.technicalSpecs = body.technicalSpecs;
    if (body.parentId !== undefined) asset.parentId = body.parentId;
    if (body.areaId !== undefined) asset.areaId = body.areaId;
    if (body.costCenterId !== undefined) asset.costCenterId = body.costCenterId;
    if (body.responsibleId !== undefined) asset.responsibleId = body.responsibleId;
    if (body.hierarchyLevel !== undefined) asset.hierarchyLevel = body.hierarchyLevel;
    if (body.manufacturer !== undefined) asset.manufacturer = body.manufacturer;
    if (body.model !== undefined) asset.model = body.model;
    if (body.serialNumber !== undefined) asset.serialNumber = body.serialNumber;
    if (body.year !== undefined) asset.year = Number(body.year);
    if (body.location !== undefined) asset.location = body.location;
    if (body.criticality !== undefined) asset.criticality = body.criticality;
    if (body.status !== undefined) asset.status = body.status;
    if (body.operatingHours !== undefined) asset.operatingHours = Number(body.operatingHours);
    if (body.acquisitionValue !== undefined) asset.acquisitionValue = Number(body.acquisitionValue);
    if (body.unitId !== undefined) asset.unitId = body.unitId ? Number(body.unitId) : null;
    if (body.hourMeter !== undefined) asset.hourMeter = Number(body.hourMeter);
    if (body.warrantyUntil !== undefined) asset.warrantyUntil = body.warrantyUntil;
    if (body.tag !== undefined) {
      const company = db.companies.find((c) => c.id === companyId);
      asset.qrCodePayload = `disponzo://asset/${normalizeCompanyCode(company?.accessCode || String(companyId))}/${asset.tag}`;
    }

    appendAudit(req.auth!.user, 'assets', id, 'update', `Equipamento ${asset.tag} atualizado`, before, asset);
    saveDb();
    res.json({ asset });
  });

  router.delete('/assets/:id', requirePermission('ativos', 'delete'), requireFeature('equipamentos'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const asset = db.assets.find((a) => a.id === id && !a.deletedAt && a.companyId === companyId);
    if (!asset) {
      res.status(404).json({ error: 'Equipamento não encontrado.' });
      return;
    }
    asset.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'assets', id, 'delete', `Exclusão lógica do equipamento ${asset.tag}`);
    saveDb();
    res.json({ ok: true });
  });

  router.post('/assets/:id/documents', requirePermission('ativos', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const assetId = Number(req.params.id);
    const { title, docType, fileUrl } = req.body as {
      title?: string;
      docType?: 'manual' | 'esquema_eletrico' | 'foto' | 'desenho' | 'certificado';
      fileUrl?: string;
    };
    if (!title?.trim()) {
      res.status(400).json({ error: 'Título do documento é obrigatório.' });
      return;
    }
    if (!db.assets.some((a) => a.id === assetId && !a.deletedAt && a.companyId === getTenantId(req))) {
      res.status(404).json({ error: 'Equipamento não encontrado nesta empresa.' });
      return;
    }
    const doc = {
      id: nextId(db.assetDocuments),
      companyId: getTenantId(req),
      assetId,
      title: title.trim(),
      docType: docType || 'manual',
      fileUrl: fileUrl?.trim() || `#doc-${Date.now()}`,
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.assetDocuments.push(doc);
    appendAudit(req.auth!.user, 'asset_documents', doc.id, 'create', `Documento anexado ao ativo #${assetId}`);
    saveDb();
    res.status(201).json({ document: doc });
  });

  router.post('/assets/:id/spare-parts', requirePermission('ativos', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const assetId = Number(req.params.id);
    const { partId, standardQty } = req.body as { partId?: number; standardQty?: number };
    if (!partId) {
      res.status(400).json({ error: 'Selecione uma peça para vincular.' });
      return;
    }
    const tenantId = getTenantId(req);
    if (
      !db.assets.some((a) => a.id === assetId && !a.deletedAt && a.companyId === tenantId) ||
      !db.parts.some((part) => part.id === Number(partId) && !part.deletedAt && part.companyId === tenantId)
    ) {
      res.status(404).json({ error: 'Equipamento ou peça não encontrado nesta empresa.' });
      return;
    }
    const exists = db.assetSpareParts.find((sp) => sp.companyId === tenantId && sp.assetId === assetId && sp.partId === Number(partId));
    if (exists) {
      exists.standardQty = Number(standardQty || 1);
      saveDb();
      res.json({ link: exists });
      return;
    }
    const link = {
      id: nextId(db.assetSpareParts),
      companyId: tenantId,
      assetId,
      partId: Number(partId),
      standardQty: Number(standardQty || 1),
    };
    db.assetSpareParts.push(link);
    appendAudit(req.auth!.user, 'asset_spare_parts', link.id, 'create', `Peça #${partId} vinculada ao ativo #${assetId}`);
    saveDb();
    res.status(201).json({ link });
  });

  // =========================================================================
  // 3. SOLICITAÇÕES DE SERVIÇO
  // =========================================================================
  router.get('/requests', requirePermission('solicitacoes', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const assets = getActiveAssets(db, companyId);
    const list = db.serviceRequests
      .filter((r) => !r.deletedAt && r.companyId === companyId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const asset = assets.find((a) => a.id === r.assetId);
        const requester = db.users.find((u) => u.id === r.requesterId);
        const reviewer = db.users.find((u) => u.id === r.reviewedBy);
        const wo = db.workOrders.find((w) => w.id === r.workOrderId);
        return {
          ...r,
          assetTag: asset?.tag || '—',
          assetName: asset?.name || '—',
          requesterName: requester?.name || '—',
          reviewerName: reviewer?.name || null,
          workOrderCode: wo?.code || null,
        };
      });

    res.json({ requests: list });
  });

  router.post('/requests', requirePermission('solicitacoes', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { assetId, description, photoUrl, urgency, productionImpact } = req.body as Partial<ServiceRequest>;
    if (!assetId || !description?.trim()) {
      res.status(400).json({ error: 'Selecione o equipamento e descreva o problema.' });
      return;
    }
    const id = nextId(db.serviceRequests);
    const code = `SS-${String(id).padStart(4, '0')}`;
    const now = new Date().toISOString();
    const created: ServiceRequest = {
      id,
      companyId: getTenantId(req),
      code,
      assetId: Number(assetId),
      requesterId: req.auth!.user.id,
      description: description.trim(),
      photoUrl: photoUrl?.trim() || '',
      urgency: urgency || 'media',
      productionImpact: productionImpact || 'sem_impacto',
      status: 'aberta',
      rejectionReason: '',
      reviewedBy: null,
      workOrderId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.serviceRequests.push(created);

    const asset = db.assets.find((a) => a.id === Number(assetId) && a.companyId === getTenantId(req));
    emitServiceRequestCreatedNotification(db, created, asset, req.auth!.user.name);

    appendAudit(req.auth!.user, 'service_requests', id, 'create', `Solicitação ${code} aberta`, null, created);
    saveDb();
    res.status(201).json({ request: created });
  });

  router.patch('/requests/:id/status', requirePermission('solicitacoes', 'approve'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const reqItem = db.serviceRequests.find((r) => r.id === id && !r.deletedAt && r.companyId === getTenantId(req));
    if (!reqItem) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }
    const { status, rejectionReason, orderType, priority, responsibleId } = req.body as {
      status?: RequestStatus;
      rejectionReason?: string;
      orderType?: WorkOrder['orderType'];
      priority?: WorkOrder['priority'];
      responsibleId?: number | null;
    };

    if (!status) {
      res.status(400).json({ error: 'Informe o novo status da solicitação.' });
      return;
    }
    if (status === 'rejeitada' && !rejectionReason?.trim()) {
      res.status(400).json({ error: 'Informe a justificativa para rejeitar a solicitação.' });
      return;
    }

    const before = { ...reqItem };
    const now = new Date().toISOString();
    reqItem.status = status;
    reqItem.reviewedBy = req.auth!.user.id;
    reqItem.updatedAt = now;
    if (status === 'rejeitada') {
      reqItem.rejectionReason = rejectionReason!.trim();
    }

    let createdOrder: WorkOrder | null = null;
    if (status === 'aprovada' && !reqItem.workOrderId) {
      const woId = nextId(db.workOrders);
      const woCode = `OS-${String(woId).padStart(4, '0')}`;
      const due = new Date();
      due.setUTCDate(due.getUTCDate() + (reqItem.urgency === 'critica' ? 1 : 3));
      createdOrder = {
        id: woId,
        companyId: reqItem.companyId ?? getTenantId(req),
        code: woCode,
        assetId: reqItem.assetId,
        requestId: reqItem.id,
        requesterId: reqItem.requesterId,
        responsibleId: responsibleId ?? null,
        specialtyId: 1,
        orderType: orderType || (reqItem.urgency === 'critica' ? 'corretiva_emergencial' : 'corretiva_planejada'),
        priority: priority || (reqItem.urgency === 'critica' ? 'emergencial' : reqItem.urgency),
        status: 'aberta',
        description: reqItem.description,
        teamName: 'Equipe Mecânica',
        dueDate: due.toISOString(),
        estimatedHours: 2.5,
        actualHours: 0,
        downtimeHours: 0,
        symptom: reqItem.description,
        failureMode: '',
        rootCause: '',
        actionTaken: '',
        laborCost: 0,
        partsCost: 0,
        thirdPartyCost: 0,
        totalCost: 0,
        openedAt: now,
        completedAt: null,
        deletedAt: null,
      };
      db.workOrders.push(createdOrder);
      reqItem.workOrderId = woId;
      db.workOrderChecklistItems.push(
        { id: nextId(db.workOrderChecklistItems), companyId: getTenantId(req), workOrderId: woId, label: 'Bloqueio e etiquetagem LOTO executados', checked: false, evidencePhotoUrl: '', sortOrder: 1 },
        { id: nextId(db.workOrderChecklistItems) + 1, companyId: getTenantId(req), workOrderId: woId, label: 'Diagnóstico, reparo e limpeza concluídos', checked: false, evidencePhotoUrl: '', sortOrder: 2 },
        { id: nextId(db.workOrderChecklistItems) + 2, companyId: getTenantId(req), workOrderId: woId, label: 'Teste operacional com produção aprovado', checked: false, evidencePhotoUrl: '', sortOrder: 3 },
      );
    }

    const statusMsgMap: Record<RequestStatus, string> = {
      aberta: 'aberta',
      em_analise: 'colocada em análise técnica',
      aprovada: `aprovada e convertida na ${createdOrder?.code || 'Ordem de Serviço'}`,
      rejeitada: `rejeitada (${reqItem.rejectionReason})`,
    };

    const asset = db.assets.find((a) => a.id === reqItem.assetId);
    addNotificationIfUnique(db, {
      companyId: reqItem.companyId ?? getTenantId(req),
      type: 'nova_solicitacao',
      severity: status === 'rejeitada' ? 'warning' : 'info',
      title: `Solicitação ${reqItem.code} atualizada`,
      message: `Sua solicitação ${reqItem.code} foi ${statusMsgMap[status]}.`,
      moduleLink: createdOrder ? 'ordens_servico' : 'solicitacoes',
      targetEntityId: createdOrder ? createdOrder.id : reqItem.id,
      assetId: asset?.id ?? reqItem.assetId,
      assetTag: asset?.tag ?? null,
      assetName: asset?.name ?? null,
      targetUserIds: [reqItem.requesterId],
      readByUserIds: [],
      createdAt: now,
    });

    if (createdOrder) {
      emitWorkOrderEventNotifications(db, createdOrder, asset, { isNew: true });
    }

    appendAudit(
      req.auth!.user,
      'service_requests',
      reqItem.id,
      'status',
      `Solicitação ${reqItem.code} alterada para ${status}`,
      before,
      reqItem,
    );
    saveDb();
    res.json({ request: reqItem, workOrder: createdOrder });
  });

  router.delete('/requests/:id', requirePermission('solicitacoes', 'delete'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const reqItem = db.serviceRequests.find((r) => r.id === id && !r.deletedAt && r.companyId === getTenantId(req));
    if (!reqItem) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }
    reqItem.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'service_requests', id, 'delete', `Exclusão lógica da solicitação ${reqItem.code}`);
    saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 4. ORDENS DE SERVIÇO (OS)
  // =========================================================================
  router.get('/work-orders', requirePermission('ordens_servico', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const assets = getActiveAssets(db, companyId);
    const { status, orderType, priority, assetId, responsibleId, search } = req.query as Record<string, string>;

    const list = getActiveOrders(db, companyId)
      .filter((w) => {
        if (status && w.status !== status) return false;
        if (orderType && w.orderType !== orderType) return false;
        if (priority && w.priority !== priority) return false;
        if (assetId && w.assetId !== Number(assetId)) return false;
        if (responsibleId && w.responsibleId !== Number(responsibleId)) return false;
        if (search) {
          const q = search.toLowerCase();
          const asset = assets.find((a) => a.id === w.assetId);
          if (
            !w.code.toLowerCase().includes(q) &&
            !w.description.toLowerCase().includes(q) &&
            !(asset?.tag.toLowerCase().includes(q)) &&
            !(asset?.name.toLowerCase().includes(q))
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.id - a.id)
      .map((w) => {
        const asset = assets.find((a) => a.id === w.assetId);
        const tech = db.technicians.find((t) => t.id === w.responsibleId);
        const requester = db.users.find((u) => u.id === w.requesterId);
        const specialty = db.specialties.find((s) => s.id === w.specialtyId);
        const checklist = db.workOrderChecklistItems
          .filter((c) => c.workOrderId === w.id)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const laborLogs = db.workOrderLaborLogs
          .filter((l) => l.workOrderId === w.id)
          .map((l) => ({
            ...l,
            technicianName: db.technicians.find((t) => t.id === l.technicianId)?.name || '—',
          }));
        const partMoves = db.stockMovements
          .filter((m) => m.workOrderId === w.id)
          .map((m) => {
            const part = db.parts.find((p) => p.id === m.partId);
            return {
              ...m,
              partCode: part?.code || '—',
              partDescription: part?.description || '—',
              partUnit: part?.unit || 'UN',
            };
          });
        return {
          ...w,
          assetTag: asset?.tag || '—',
          assetName: asset?.name || '—',
          assetLocation: asset?.location || '—',
          responsibleName: tech?.name || 'Não atribuído',
          requesterName: requester?.name || 'Sistema',
          specialtyName: specialty?.name || '—',
          checklist,
          laborLogs,
          partMoves,
        };
      });

    res.json({
      workOrders: list,
      technicians: db.technicians.filter((t) => !t.deletedAt && t.active && t.companyId === companyId),
      specialties: db.specialties.filter((s) => !s.deletedAt && s.companyId === companyId),
      failureTypes: db.failureTypes.filter((f) => !f.deletedAt && f.companyId === companyId),
      failureCauses: db.failureCauses.filter((f) => !f.deletedAt && f.companyId === companyId),
    });
  });

  router.post('/work-orders', requirePermission('ordens_servico', 'create'), requireFeature('criar_os'), (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<WorkOrder>;
    if (!body.assetId || !body.description?.trim()) {
      res.status(400).json({ error: 'Equipamento e descrição da OS são obrigatórios.' });
      return;
    }

    const tenantId = getTenantId(req);
    const assetCheck = db.assets.find((a) =>
      a.id === Number(body.assetId) && !a.deletedAt && a.companyId === tenantId);
    if (!assetCheck) {
      res.status(404).json({ error: 'Equipamento não encontrado nesta empresa.' });
      return;
    }
    if (body.responsibleId && !db.technicians.some((t) =>
      t.id === Number(body.responsibleId) && !t.deletedAt && t.companyId === tenantId)
      && !db.users.some((u) =>
        u.id === Number(body.responsibleId) && !u.deletedAt && u.companyId === tenantId)) {
      res.status(400).json({ error: 'Responsável não encontrado nesta empresa.' });
      return;
    }
    const id = nextId(db.workOrders);
    const code = `OS-${String(id).padStart(4, '0')}`;
    const now = new Date().toISOString();
    // OS nasce aberta/programada: execucao e conclusao passam pelo fluxo do mecanico.
    const status: WorkOrderStatus = body.status === 'programada' || body.scheduledAt
      ? 'programada'
      : 'aberta';

    const created: WorkOrder = {
      id,
      companyId: getTenantId(req),
      code,
      assetId: Number(body.assetId),
      requestId: body.requestId ?? null,
      requesterId: req.auth!.user.id,
      responsibleId: body.responsibleId ? Number(body.responsibleId) : null,
      specialtyId: body.specialtyId ? Number(body.specialtyId) : 1,
      orderType: body.orderType || 'corretiva_planejada',
      priority: body.priority || 'media',
      status,
      description: body.description.trim(),
      teamName: body.teamName?.trim() || 'Equipe Manutenção',
      dueDate: body.dueDate || body.scheduledAt || new Date(Date.now() + 3 * 86400000).toISOString(),
      scheduledAt: body.scheduledAt || body.dueDate || undefined,
      estimatedHours: Number(body.estimatedHours || 2),
      actualHours: 0,
      downtimeHours: Number(body.downtimeHours || 0),
      symptom: body.symptom?.trim() || '',
      failureMode: body.failureMode?.trim() || '',
      rootCause: body.rootCause?.trim() || '',
      actionTaken: body.actionTaken?.trim() || '',
      noPartsUsedConfirmed: false,
      laborCost: 0,
      partsCost: 0,
      thirdPartyCost: Number(body.thirdPartyCost || 0),
      totalCost: Number(body.thirdPartyCost || 0),
      openedAt: now,
      completedAt: null,
      deletedAt: null,
    };

    db.workOrders.push(created);

    const baseCheckId = nextId(db.workOrderChecklistItems);
    db.workOrderChecklistItems.push(
      { id: baseCheckId, companyId: getTenantId(req), workOrderId: id, label: 'Bloqueio e etiquetagem LOTO executados', checked: false, evidencePhotoUrl: '', sortOrder: 1 },
      { id: baseCheckId + 1, companyId: getTenantId(req), workOrderId: id, label: 'Execução técnica e limpeza da área', checked: false, evidencePhotoUrl: '', sortOrder: 2 },
      { id: baseCheckId + 2, companyId: getTenantId(req), workOrderId: id, label: 'Teste funcional e liberação operacional', checked: false, evidencePhotoUrl: '', sortOrder: 3 },
    );

    const asset = assetCheck;

    emitWorkOrderEventNotifications(db, created, asset, { isNew: true });

    appendAudit(req.auth!.user, 'work_orders', id, 'create', `OS ${code} aberta`, null, created);
    emitWebhook(db, tenantId, 'work_order.created', { workOrderId: id, code, assetId: created.assetId, status, priority: created.priority });
    saveDb();
    res.status(201).json({ workOrder: created });
  });

  function applyWorkOrderUpdate(
    db: DatabaseState,
    wo: WorkOrder,
    payload: Partial<WorkOrder>,
    actor: { id: number; name: string },
    auth?: NonNullable<AuthedRequest['auth']>,
  ): { ok: true } | { ok: false; error: string } {
    // Atalhos fechados: execucao/pausa/finalizacao/conclusao/reagendamento
    // so pelos fluxos proprios (cronometro do mecanico, parecer+assinatura,
    // reagendamento com motivo e historico).
    if (payload.status !== undefined && payload.status !== wo.status) {
      if (payload.status === 'concluida') {
        return { ok: false, error: 'Concluir exige finalizar o serviço e registrar parecer técnico com assinatura (fluxo do mecânico).' };
      }
      if (payload.status === 'em_execucao' || payload.status === 'pausada'
        || payload.status === 'aguardando_parecer') {
        return { ok: false, error: 'Use o cronômetro de execução do mecânico para iniciar, pausar e finalizar.' };
      }
      if (wo.status === 'concluida') {
        return { ok: false, error: 'OS concluída não pode mudar de status.' };
      }
    }
    if (payload.dueDate !== undefined && payload.dueDate !== wo.dueDate) {
      return { ok: false, error: 'Para mudar a data, use o reagendamento com motivo (histórico registrado).' };
    }
    if (payload.scheduledAt !== undefined && payload.scheduledAt !== wo.scheduledAt) {
      return { ok: false, error: 'Para mudar a data, use o reagendamento com motivo (histórico registrado).' };
    }
    if (payload.responsibleId !== undefined
      && (payload.responsibleId ? Number(payload.responsibleId) : null) !== wo.responsibleId
      && auth && !auth.user.isSuperAdmin
      && !userHasFeature(db, auth.user, 'atribuir_responsavel')) {
      return { ok: false, error: 'Sem permissão para atribuir responsável.' };
    }
    const nextRootCause = payload.rootCause !== undefined ? payload.rootCause : wo.rootCause;
    const nextActionTaken = payload.actionTaken !== undefined ? payload.actionTaken : wo.actionTaken;
    const nextDowntime = payload.downtimeHours !== undefined ? Number(payload.downtimeHours) : wo.downtimeHours;
    const nextNoParts = payload.noPartsUsedConfirmed !== undefined ? Boolean(payload.noPartsUsedConfirmed) : Boolean(wo.noPartsUsedConfirmed);
    const nextStatus = payload.status !== undefined ? payload.status : wo.status;

    if (nextStatus === 'concluida') {
      const netParts = db.stockMovements
        .filter((m) => m.workOrderId === wo.id)
        .reduce((sum, m) => (m.movementType === 'saida_os' ? sum + m.quantity : m.movementType === 'devolucao' ? sum - m.quantity : sum), 0);

      const validation = validateWorkOrderCompletion(
        {
          rootCause: nextRootCause,
          actionTaken: nextActionTaken,
          downtimeHours: nextDowntime,
          noPartsUsedConfirmed: nextNoParts,
        },
        netParts,
      );
      if (!validation.valid) {
        return { ok: false, error: validation.errors.join(' ') };
      }
    }

    const before = { ...wo };
    if (payload.description !== undefined) wo.description = payload.description.trim();
    if (payload.orderType !== undefined) wo.orderType = payload.orderType;
    if (payload.priority !== undefined) wo.priority = payload.priority;
    if (payload.responsibleId !== undefined) wo.responsibleId = payload.responsibleId ? Number(payload.responsibleId) : null;
    if (payload.specialtyId !== undefined) wo.specialtyId = payload.specialtyId ? Number(payload.specialtyId) : null;
    if (payload.teamName !== undefined) wo.teamName = payload.teamName;
    if (payload.dueDate !== undefined) wo.dueDate = payload.dueDate;
    if (payload.estimatedHours !== undefined) wo.estimatedHours = Number(payload.estimatedHours);
    if (payload.downtimeHours !== undefined) wo.downtimeHours = Number(payload.downtimeHours);
    if (payload.symptom !== undefined) wo.symptom = payload.symptom;
    if (payload.failureMode !== undefined) wo.failureMode = payload.failureMode;
    if (payload.rootCause !== undefined) wo.rootCause = payload.rootCause;
    if (payload.actionTaken !== undefined) wo.actionTaken = payload.actionTaken;
    if (payload.noPartsUsedConfirmed !== undefined) wo.noPartsUsedConfirmed = Boolean(payload.noPartsUsedConfirmed);
    if (payload.thirdPartyCost !== undefined) wo.thirdPartyCost = Number(payload.thirdPartyCost);

    wo.status = nextStatus;
    if (nextStatus === 'concluida' && !wo.completedAt) {
      wo.completedAt = new Date().toISOString();
    }
    if (nextStatus === 'em_execucao') {
      const asset = db.assets.find((a) => a.id === wo.assetId);
      if (asset && asset.status === 'operando') {
        asset.status = 'em_manutencao';
      }
    }
    if (nextStatus === 'concluida') {
      const asset = db.assets.find((a) => a.id === wo.assetId);
      if (asset && (asset.status === 'em_manutencao' || asset.status === 'parado')) {
        const otherBlocking = db.workOrders.some(
          (other) =>
            !other.deletedAt &&
            other.id !== wo.id &&
            other.assetId === asset.id &&
            (other.status === 'em_execucao' || other.status === 'aguardando_peca'),
        );
        if (!otherBlocking) {
          asset.status = 'operando';
        }
      }

      // Reagenda automaticamente todos os planos preventivos vinculados (incluindo OS agrupada!)
      if (Array.isArray(wo.sourcePlanIds) && wo.sourcePlanIds.length > 0 && before.status !== 'concluida') {
        const completionDate = (wo.completedAt || new Date().toISOString()).slice(0, 10);
        const rescheduleBaseOverride = (payload as { rescheduleBase?: 'programada' | 'real' }).rescheduleBase;
        for (const planId of wo.sourcePlanIds) {
          const plan = db.preventivePlans.find((p) => p.id === planId && !p.deletedAt);
          if (!plan) continue;
          const nextDue = computeRescheduledDate(plan, completionDate, rescheduleBaseOverride);
          plan.lastExecutionAt = completionDate;
          plan.nextExecutionAt = nextDue;
        }
        syncAutomaticNotifications(db);
      }
    }

    recalculateOrder(db, wo);
    appendAudit(actor, 'work_orders', wo.id, 'update', `OS ${wo.code} atualizada (${wo.status})`, before, wo);
    return { ok: true };
  }

  router.put('/work-orders/:id', requirePermission('ordens_servico', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const wo = db.workOrders.find((w) => w.id === id && !w.deletedAt && w.companyId === getTenantId(req));
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return;
    }
    const previousResponsibleId = wo.responsibleId;
    const result = applyWorkOrderUpdate(db, wo, req.body as Partial<WorkOrder>, req.auth!.user, req.auth!);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const asset = db.assets.find((a) => a.id === wo.assetId);
    emitWorkOrderEventNotifications(db, wo, asset, {
      isNew: false,
      previousResponsibleId,
    });
    saveDb();
    res.json({ workOrder: wo });
  });

  router.patch('/work-orders/:id/status', requirePermission('ordens_servico', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const wo = db.workOrders.find((w) => w.id === id && !w.deletedAt && w.companyId === getTenantId(req));
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return;
    }
    const previousResponsibleId = wo.responsibleId;
    const result = applyWorkOrderUpdate(db, wo, req.body as Partial<WorkOrder>, req.auth!.user, req.auth!);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const asset = db.assets.find((a) => a.id === wo.assetId);
    emitWorkOrderEventNotifications(db, wo, asset, {
      isNew: false,
      previousResponsibleId,
    });
    saveDb();
    res.json({ workOrder: wo });
  });

  router.patch('/work-orders/:id/checklist/:itemId', (req: AuthedRequest, res) => {
    const db = getDb();
    const woId = Number(req.params.id);
    const itemId = Number(req.params.itemId);
    const wo = db.workOrders.find((w) =>
      w.id === woId && !w.deletedAt && w.companyId === getTenantId(req));
    const item = wo
      ? db.workOrderChecklistItems.find((c) => c.id === itemId && c.workOrderId === woId)
      : undefined;
    if (!wo || !item) {
      res.status(404).json({ error: 'Item de checklist não encontrado.' });
      return;
    }
    if (!canActOnExecution(db, req, wo, 'checklist')) {
      res.status(403).json({ error: 'Somente o mecânico que está executando marca o checklist.' });
      return;
    }
    if (!wo.executionStartedAt || wo.executionFinishedAt) {
      res.status(400).json({ error: 'Checklist só pode ser marcado após iniciar e antes de finalizar o serviço.' });
      return;
    }
    const { checked, evidencePhotoUrl } = req.body as { checked?: boolean; evidencePhotoUrl?: string };
    if (evidencePhotoUrl !== undefined && evidencePhotoUrl !== ''
      && !validImageDataUrl(evidencePhotoUrl)) {
      res.status(400).json({ error: 'Foto de evidência inválida: envie imagem (data:image) de até ~1,1 MB.' });
      return;
    }
    if (checked !== undefined) item.checked = Boolean(checked);
    if (evidencePhotoUrl !== undefined) item.evidencePhotoUrl = evidencePhotoUrl;
    auditAs(req, 'work_orders', wo.id, 'update',
      `Checklist da ${wo.code} atualizado por ${req.auth!.user.name}`);
    saveDb();
    res.json({ item });
  });

  router.post('/work-orders/:id/labor', requirePermission('ordens_servico', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const woId = Number(req.params.id);
    const wo = db.workOrders.find((w) => w.id === woId && !w.deletedAt && w.companyId === getTenantId(req));
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return;
    }
    const { technicianId, startedAt, endedAt, hours } = req.body as {
      technicianId?: number;
      startedAt?: string;
      endedAt?: string;
      hours?: number;
    };
    if (wo.executionFinishedAt || wo.status === 'concluida' || wo.status === 'cancelada') {
      res.status(400).json({ error: 'Apontamento manual não substitui o cronômetro nem altera OS finalizada.' });
      return;
    }
    const tech = db.technicians.find((t) => t.id === Number(technicianId) && !t.deletedAt && t.companyId === getTenantId(req));
    if (!tech) {
      res.status(400).json({ error: 'Selecione um técnico válido.' });
      return;
    }
    if (req.auth!.profile.slug === 'tecnico' && tech.userId !== req.auth!.user.id) {
      res.status(403).json({ error: 'Mecânico só aponta horas para si mesmo.' });
      return;
    }
    let calcHours = Number(hours || 0);
    if (!calcHours && startedAt && endedAt) {
      const diff = (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 3600000;
      calcHours = round2(Math.max(0, diff));
    }
    if (calcHours <= 0) {
      res.status(400).json({ error: 'Informe uma quantidade de horas maior que zero.' });
      return;
    }

    const log = {
      id: nextId(db.workOrderLaborLogs),
      companyId: getTenantId(req),
      workOrderId: woId,
      technicianId: tech.id,
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || new Date().toISOString(),
      hours: round2(calcHours),
      calculatedCost: round2(calcHours * tech.hourlyCost),
    };
    db.workOrderLaborLogs.push(log);
    recalculateOrder(db, wo);
    appendAudit(req.auth!.user, 'work_order_labor', log.id, 'create', `Apontamento de ${log.hours}h na ${wo.code}`);
    saveDb();
    res.status(201).json({ log, workOrder: wo });
  });

  router.post('/work-orders/:id/parts', requirePermission('ordens_servico', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const woId = Number(req.params.id);
    const wo = db.workOrders.find((w) => w.id === woId && !w.deletedAt && w.companyId === getTenantId(req));
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return;
    }
    if (wo.status === 'concluida' || wo.status === 'cancelada') {
      res.status(400).json({ error: 'Não é possível baixar peças em OS concluída/cancelada.' });
      return;
    }
    if (!isOwnerReq(req)
      && !userHasFeature(db, req.auth!.user, 'baixar_pecas')
      && !canActOnExecution(db, req, wo, 'executar_servico')) {
      res.status(403).json({ error: 'Sem permissão para baixar peças.' });
      return;
    }
    const { partId, quantity, movementType = 'saida_os', notes } = req.body as {
      partId?: number;
      quantity?: number;
      movementType?: 'saida_os' | 'devolucao';
      notes?: string;
    };
    const part = db.parts.find((p) => p.id === Number(partId) && !p.deletedAt && p.companyId === getTenantId(req));
    if (!part) {
      res.status(400).json({ error: 'Peça não encontrada no almoxarifado.' });
      return;
    }
    const qty = Number(quantity || 0);
    if (qty <= 0) {
      res.status(400).json({ error: 'Quantidade deve ser maior que zero.' });
      return;
    }
    if (movementType === 'saida_os' && part.balance < qty) {
      res.status(400).json({
        error: `Saldo insuficiente para ${part.code} (${part.balance} ${part.unit} disponíveis).`,
      });
      return;
    }

    part.balance = round2(
      movementType === 'saida_os' ? part.balance - qty : part.balance + qty,
    );
    const now = new Date().toISOString();
    part.lastMovementAt = now;

    const movement = {
      id: nextId(db.stockMovements),
      companyId: getTenantId(req),
      partId: part.id,
      workOrderId: woId,
      userId: req.auth!.user.id,
      movementType,
      quantity: qty,
      unitCost: part.unitCost,
      notes: notes?.trim() || `${movementType === 'saida_os' ? 'Baixa' : 'Devolução'} na ${wo.code}`,
      createdAt: now,
    };
    db.stockMovements.push(movement);

    emitLowStockNotification(db, part);
    if (part.balance <= part.minStock) emitWebhook(db, getTenantId(req), 'stock.low', { partId: part.id, code: part.code, balance: part.balance, minStock: part.minStock });
    recalculateOrder(db, wo);
    syncAbcClasses(db);
    appendAudit(req.auth!.user, 'stock_movements', movement.id, 'create', `${movement.notes} (${qty} ${part.unit})`);
    saveDb();
    res.status(201).json({ movement, workOrder: wo, part });
  });

  router.delete('/work-orders/:id', requirePermission('ordens_servico', 'delete'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const wo = db.workOrders.find((w) => w.id === id && !w.deletedAt && w.companyId === getTenantId(req));
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return;
    }
    wo.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'work_orders', id, 'delete', `Exclusão lógica da ${wo.code}`);
    saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 5. MANUTENÇÃO PREVENTIVA
  // =========================================================================
  router.get('/preventives', requirePermission('preventivas', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    const assets = getActiveAssets(db, companyId);
    const eqTypes = db.equipmentTypes.filter((t) => !t.deletedAt && t.companyId === companyId);
    const areas = db.areas.filter((a) => !a.deletedAt && a.companyId === companyId);
    const now = nowInSaoPaulo();

    const companyPlans = db.preventivePlans.filter(
      (p) => !p.deletedAt && p.companyId === companyId,
    );

    const plans = companyPlans
      .map((p) => {
        const asset = assets.find((a) => a.id === p.assetId);
        const eqType = eqTypes.find((t) => t.id === asset?.equipmentTypeId);
        const area = areas.find((a) => a.id === asset?.areaId);
        const tech = db.technicians.find((t) => t.id === p.responsibleId);
        const nextDate = new Date(`${p.nextExecutionAt.slice(0, 10)}T12:00:00Z`);
        const diffDays = Math.ceil((nextDate.getTime() - now.getTime()) / 86400000);
        const isOverdue = p.active && diffDays < 0;
        const isDueSoon = p.active && diffDays >= 0 && diffDays <= p.leadDays;
        const fk = inferFrequencyKind(p);
        return {
          ...p,
          frequencyKind: fk,
          frequencyLabel: FREQUENCY_KIND_LABELS[fk],
          upcomingExecutions: computeNextExecutions(p, 6),
          assetTag: asset?.tag || '—',
          assetName: asset?.name || '—',
          assetHours: asset?.operatingHours || 0,
          equipmentTypeId: eqType?.id ?? null,
          equipmentTypeName: eqType?.name || 'Não classificado',
          equipmentTypeColor: eqType?.color || '#64748B',
          areaId: area?.id ?? null,
          areaName: area?.name || 'Planta Geral',
          responsibleName: tech?.name || '—',
          diffDays,
          isOverdue,
          isDueSoon,
        };
      })
      .sort((a, b) => a.nextExecutionAt.localeCompare(b.nextExecutionAt));

    const activeCount = plans.filter((p) => p.active).length || 1;
    const overdueCount = plans.filter((p) => p.isOverdue).length;
    const compliancePercent = round2(((activeCount - overdueCount) / activeCount) * 100);

    const mergeGroups = detectUpcomingMergeGroups(
      companyPlans,
      assets,
      company?.preventiveMergeWindowDays ?? 7,
      (db.dismissedMergePairs || []).filter((d) => d.companyId === companyId),
      now,
    );

    const mergeHistory = (db.preventiveMergeHistory || [])
      .filter((h) => h.companyId === companyId)
      .slice(0, 100);

    res.json({
      plans,
      compliancePercent,
      overdueCount,
      dueSoonCount: plans.filter((p) => p.isDueSoon).length,
      mergeWindowDays: company?.preventiveMergeWindowDays ?? 7,
      mergeGroups,
      mergeHistory,
      technicians: db.technicians.filter((t) => !t.deletedAt && t.active && t.companyId === companyId),
      assets: assets.filter((a) => a.hierarchyLevel === 'maquina'),
      equipmentTypes: eqTypes,
      areas,
      parts: getActiveParts(db, companyId),
    });
  });

  router.post('/preventives', requirePermission('preventivas', 'create'), requireFeature('criar_planejadas'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const body = req.body as Partial<PreventivePlan>;
    if (!body.assetId || !body.title?.trim() || !body.nextExecutionAt) {
      res.status(400).json({ error: 'Equipamento, título e próxima execução são obrigatórios.' });
      return;
    }
    const fk = body.frequencyKind || inferFrequencyKind({ frequencyType: body.frequencyType || 'dias', intervalValue: Number(body.intervalValue || 30) });
    const id = nextId(db.preventivePlans);
    const code = `PREV-${String(id).padStart(3, '0')}`;
    const created: PreventivePlan = {
      id,
      companyId,
      code,
      assetId: Number(body.assetId),
      responsibleId: body.responsibleId ? Number(body.responsibleId) : null,
      teamName: body.teamName?.trim() || 'Equipe Preventiva',
      title: body.title.trim(),
      routeType: body.routeType || 'preventiva',
      frequencyKind: fk,
      frequencyType: fk === 'horas' ? 'horas' : 'dias',
      intervalValue: Number(body.intervalValue || 30),
      leadDays: Number(body.leadDays || 5),
      estimatedHours: Number(body.estimatedHours || 2),
      firstExecutionAt: (body.firstExecutionAt || body.nextExecutionAt).slice(0, 10),
      lastExecutionAt: body.lastExecutionAt || null,
      nextExecutionAt: body.nextExecutionAt.slice(0, 10),
      rescheduleBase: body.rescheduleBase || 'programada',
      tasks: Array.isArray(body.tasks) && body.tasks.length > 0 ? body.tasks : ['Inspeção geral e lubrificação'],
      plannedParts: Array.isArray(body.plannedParts) ? body.plannedParts : [],
      active: body.active !== undefined ? Boolean(body.active) : true,
      deletedAt: null,
    };
    db.preventivePlans.push(created);
    syncAutomaticNotifications(db);
    appendAudit(req.auth!.user, 'preventive_plans', id, 'create', `Plano ${code} criado`);
    saveDb();
    res.status(201).json({ plan: created });
  });

  router.put('/preventives/:id', requirePermission('preventivas', 'edit'), requireFeature('criar_planejadas'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const plan = db.preventivePlans.find((p) => p.id === id && !p.deletedAt && p.companyId === companyId);
    if (!plan) {
      res.status(404).json({ error: 'Plano preventivo não encontrado.' });
      return;
    }
    const body = req.body as Partial<PreventivePlan>;
    if (body.title !== undefined) plan.title = body.title.trim();
    if (body.assetId !== undefined) plan.assetId = Number(body.assetId);
    if (body.responsibleId !== undefined) plan.responsibleId = body.responsibleId ? Number(body.responsibleId) : null;
    if (body.teamName !== undefined) plan.teamName = body.teamName.trim();
    if (body.routeType !== undefined) plan.routeType = body.routeType;
    if (body.frequencyKind !== undefined) {
      plan.frequencyKind = body.frequencyKind;
      plan.frequencyType = body.frequencyKind === 'horas' ? 'horas' : 'dias';
    }
    if (body.frequencyType !== undefined) plan.frequencyType = body.frequencyType;
    if (body.intervalValue !== undefined) plan.intervalValue = Number(body.intervalValue);
    if (body.leadDays !== undefined) plan.leadDays = Number(body.leadDays);
    if (body.estimatedHours !== undefined) plan.estimatedHours = Number(body.estimatedHours);
    if (body.firstExecutionAt !== undefined) plan.firstExecutionAt = body.firstExecutionAt.slice(0, 10);
    if (body.nextExecutionAt !== undefined) plan.nextExecutionAt = body.nextExecutionAt.slice(0, 10);
    if (body.rescheduleBase !== undefined) plan.rescheduleBase = body.rescheduleBase;
    if (body.tasks !== undefined) plan.tasks = body.tasks;
    if (Array.isArray(body.plannedParts)) plan.plannedParts = body.plannedParts;
    if (body.active !== undefined) plan.active = Boolean(body.active);

    syncAutomaticNotifications(db);
    appendAudit(req.auth!.user, 'preventive_plans', id, 'update', `Plano ${plan.code} atualizado`);
    saveDb();
    res.json({ plan });
  });

  // Agrupar 2+ preventivas próximas do mesmo equipamento em UMA ÚNICA OS
  router.post('/preventives/merge', requirePermission('preventivas', 'edit'), requireFeature('criar_planejadas'), async (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    const { planIds, mode, customDate } = req.body as {
      planIds?: number[];
      mode?: 'mais_cedo' | 'mais_tarde' | 'especifica';
      customDate?: string;
    };

    if (!Array.isArray(planIds) || planIds.length < 2) {
      res.status(400).json({ error: 'Selecione ao menos 2 planos preventivos para juntar.' });
      return;
    }

    const plans = db.preventivePlans.filter(
      (p) => !p.deletedAt && p.companyId === companyId && planIds.includes(p.id),
    );
    if (plans.length < 2) {
      res.status(404).json({ error: 'Planos preventivos não encontrados nesta empresa.' });
      return;
    }

    const assetId = plans[0].assetId;
    if (plans.some((p) => p.assetId !== assetId)) {
      res.status(400).json({ error: 'Apenas preventivas do mesmo equipamento podem ser agrupadas.' });
      return;
    }

    const datesSorted = plans.map((p) => p.nextExecutionAt.slice(0, 10)).sort();
    const chosenMode = mode || 'mais_cedo';
    let targetDate = datesSorted[0];
    if (chosenMode === 'mais_tarde') {
      targetDate = datesSorted[datesSorted.length - 1];
    } else if (chosenMode === 'especifica') {
      if (!customDate || !/^\d{4}-\d{2}-\d{2}$/.test(customDate.slice(0, 10))) {
        res.status(400).json({ error: 'Informe uma data específica válida (AAAA-MM-DD).' });
        return;
      }
      targetDate = customDate.slice(0, 10);
    }

    const combinedTasks = combinePreventiveChecklists(plans);
    const combinedParts: PlannedPartItem[] = combinePreventiveParts(plans);
    const totalEstimatedHours = round2(plans.reduce((s, p) => s + Number(p.estimatedHours || 2), 0));
    const responsibleId = plans.find((p) => p.responsibleId)?.responsibleId ?? null;
    const tech = db.technicians.find((t) => t.id === responsibleId);
    const asset = db.assets.find((a) => a.id === assetId);
    const now = new Date().toISOString();

    const woId = nextId(db.workOrders);
    const woCode = `OS-${String(woId).padStart(4, '0')}`;
    const wo: WorkOrder = {
      id: woId,
      companyId,
      code: woCode,
      assetId,
      requestId: null,
      requesterId: req.auth!.user.id,
      responsibleId,
      specialtyId: tech?.specialtyId || 1,
      sourcePlanIds: plans.map((p) => p.id),
      sourcePlanCodes: plans.map((p) => p.code),
      plannedParts: combinedParts,
      orderType: 'preventiva',
      priority: 'alta',
      status: 'programada',
      description: `[AGRUPADA: ${plans.map((p) => p.code).join(' + ')}] ${plans.map((p) => p.title).join(' | ')}`,
      teamName: plans[0].teamName || 'Equipe Preventiva',
      dueDate: `${targetDate}T17:00:00.000Z`,
      estimatedHours: totalEstimatedHours,
      actualHours: 0,
      downtimeHours: 0,
      symptom: 'Execução agrupada de preventivas próximas',
      failureMode: 'Preventiva Agrupada',
      rootCause: '',
      actionTaken: '',
      laborCost: 0,
      partsCost: 0,
      thirdPartyCost: 0,
      totalCost: 0,
      openedAt: now,
      completedAt: null,
      deletedAt: null,
    };
    db.workOrders.push(wo);

    let checkId = nextId(db.workOrderChecklistItems);
    combinedTasks.forEach((task, idx) => {
      db.workOrderChecklistItems.push({
        id: checkId++,
        companyId,
        workOrderId: woId,
        label: task,
        checked: false,
        evidencePhotoUrl: '',
        sortOrder: idx + 1,
      });
    });

    const originalDates = plans.map((p) => p.nextExecutionAt.slice(0, 10));
    const pairKeyBefore = buildMergePairKey(plans);
    // Registrar histórico de agrupamento
    db.preventiveMergeHistory.unshift({
      id: nextId(db.preventiveMergeHistory),
      companyId,
      assetId,
      assetTag: asset?.tag || '—',
      assetName: asset?.name || '—',
      planIds: plans.map((p) => p.id),
      planCodes: plans.map((p) => p.code),
      planTitles: plans.map((p) => p.title),
      originalDates,
      targetDate,
      mode: chosenMode,
      workOrderId: woId,
      workOrderCode: woCode,
      mergedByUserId: req.auth!.user.id,
      mergedByName: req.auth!.user.name,
      createdAt: now,
    });

    // Sincronizar data dos planos para a data escolhida enquanto a OS agrupada está programada
    // (ao concluir a OS agrupada, cada plano é reagendado automaticamente pela sua própria frequência!)
    for (const p of plans) {
      p.nextExecutionAt = targetDate;
    }

    // Marcar par como já tratado para não re-alertar imediatamente para esta mesma data
    db.dismissedMergePairs.push({
      id: nextId(db.dismissedMergePairs),
      companyId,
      pairKey: buildMergePairKey(plans),
      assetId,
      planIds: plans.map((p) => p.id),
      dismissedByName: req.auth!.user.name,
      createdAt: now,
    });
    if (pairKeyBefore !== buildMergePairKey(plans)) {
      db.dismissedMergePairs.push({
        id: nextId(db.dismissedMergePairs),
        companyId,
        pairKey: pairKeyBefore,
        assetId,
        planIds: plans.map((p) => p.id),
        dismissedByName: req.auth!.user.name,
        createdAt: now,
      });
    }

    emitWorkOrderEventNotifications(db, wo, asset, { isNew: true });
    appendAudit(
      req.auth!.user,
      'preventive_plans',
      woId,
      'create',
      `Preventivas ${plans.map((p) => p.code).join(' + ')} agrupadas na ${woCode} (${targetDate})`,
    );
    saveDb();
    res.status(201).json({ workOrder: wo, targetDate, combinedTasks, combinedParts });
  });

  // Marcar par de preventivas como "Manter separadas" (não alerta novamente para o mesmo par/data)
  router.post('/preventives/dismiss-merge', requirePermission('preventivas', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const { pairKey, assetId, planIds } = req.body as {
      pairKey?: string;
      assetId?: number;
      planIds?: number[];
    };
    if (!pairKey?.trim() || !assetId || !Array.isArray(planIds)) {
      res.status(400).json({ error: 'Dados do par de preventivas inválidos.' });
      return;
    }
    if (!db.dismissedMergePairs.some((d) => d.companyId === companyId && d.pairKey === pairKey)) {
      db.dismissedMergePairs.push({
        id: nextId(db.dismissedMergePairs),
        companyId,
        pairKey,
        assetId: Number(assetId),
        planIds: planIds.map(Number),
        dismissedByName: req.auth!.user.name,
        createdAt: new Date().toISOString(),
      });
      appendAudit(req.auth!.user, 'preventive_plans', Number(assetId), 'update', `Preventivas ${planIds.join(' + ')} mantidas separadas`);
      saveDb();
    }
    res.json({ ok: true });
  });

  router.post('/preventives/generate', requirePermission('preventivas', 'approve'), requireFeature('criar_planejadas'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const { planId } = req.body as { planId?: number };
    const now = nowInSaoPaulo();
    const candidates = db.preventivePlans.filter((p) => {
      if (p.deletedAt || !p.active || p.companyId !== companyId) return false;
      if (planId) return p.id === Number(planId);
      const triggerDate = new Date(p.nextExecutionAt);
      triggerDate.setUTCDate(triggerDate.getUTCDate() - p.leadDays);
      return triggerDate <= now;
    });

    const generated: WorkOrder[] = [];
    for (const plan of candidates) {
      const existingOpen = db.workOrders.find(
        (w) =>
          !w.deletedAt &&
          w.companyId === companyId &&
          w.assetId === plan.assetId &&
          w.orderType === (plan.routeType === 'inspecao' ? 'inspecao' : 'preventiva') &&
          (w.description.includes(plan.code) || (w.sourcePlanIds || []).includes(plan.id)) &&
          w.status !== 'concluida' &&
          w.status !== 'cancelada',
      );
      if (existingOpen) continue;

      const woId = nextId(db.workOrders);
      const woCode = `OS-${String(woId).padStart(4, '0')}`;
      const tech = db.technicians.find((t) => t.id === plan.responsibleId);
      const wo: WorkOrder = {
        id: woId,
        companyId,
        code: woCode,
        assetId: plan.assetId,
        requestId: null,
        requesterId: req.auth!.user.id,
        responsibleId: plan.responsibleId,
        specialtyId: tech?.specialtyId || 1,
        sourcePlanIds: [plan.id],
        sourcePlanCodes: [plan.code],
        plannedParts: [...(plan.plannedParts || [])],
        orderType: plan.routeType === 'inspecao' ? 'inspecao' : 'preventiva',
        priority: new Date(plan.nextExecutionAt) < now ? 'alta' : 'media',
        status: 'programada',
        description: `[${plan.code}] ${plan.title}`,
        teamName: plan.teamName || 'Equipe Preventiva',
        dueDate: new Date(`${plan.nextExecutionAt.slice(0, 10)}T17:00:00Z`).toISOString(),
        estimatedHours: Number(plan.estimatedHours || 2.5),
        actualHours: 0,
        downtimeHours: 0,
        symptom: 'Execução programada de plano preventivo',
        failureMode: 'Preventiva Programada',
        rootCause: '',
        actionTaken: '',
        laborCost: 0,
        partsCost: 0,
        thirdPartyCost: 0,
        totalCost: 0,
        openedAt: new Date().toISOString(),
        completedAt: null,
        deletedAt: null,
      };
      db.workOrders.push(wo);
      const asset = db.assets.find((a) => a.id === wo.assetId);
      emitWorkOrderEventNotifications(db, wo, asset, { isNew: true });
      let checkId = nextId(db.workOrderChecklistItems);
      plan.tasks.forEach((task, idx) => {
        db.workOrderChecklistItems.push({
          id: checkId++,
          companyId,
          workOrderId: woId,
          label: task,
          checked: false,
          evidencePhotoUrl: '',
          sortOrder: idx + 1,
        });
      });

      generated.push(wo);
    }

    if (generated.length > 0) {
      syncAutomaticNotifications(db);
      appendAudit(
        req.auth!.user,
        'preventive_plans',
        planId || 0,
        'create',
        `${generated.length} OS preventivas geradas automaticamente`,
      );
      saveDb();
    }

    res.json({ generatedCount: generated.length, generatedOrders: generated });
  });

  router.delete('/preventives/:id', requirePermission('preventivas', 'delete'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const plan = db.preventivePlans.find((p) => p.id === id && !p.deletedAt && p.companyId === companyId);
    if (!plan) {
      res.status(404).json({ error: 'Plano não encontrado.' });
      return;
    }
    plan.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'preventive_plans', id, 'delete', `Exclusão lógica do plano ${plan.code}`);
    saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 6. ESTOQUE / ALMOXARIFADO
  // =========================================================================
  router.get('/parts', requirePermission('estoque', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    syncAbcClasses(db);
    const companyPartsAll = getActiveParts(db, companyId);
    const abcMap = new Map(
      calculateAbcClassification(companyPartsAll, db.stockMovements.filter((m) => m.companyId === companyId)).map((x) => [x.partId, x]),
    );
    const now = nowInSaoPaulo();
    const { search, belowMin, abcClass } = req.query as Record<string, string>;

    const parts = companyPartsAll
      .filter((p) => {
        if (belowMin === 'true' && p.balance > p.minStock) return false;
        if (abcClass && p.abcClass !== abcClass) return false;
        if (search) {
          const q = search.toLowerCase();
          if (
            !p.code.toLowerCase().includes(q) &&
            !p.description.toLowerCase().includes(q) &&
            !p.physicalLocation.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .map((p) => {
        const reservedQty = db.partReservations
          .filter((r) => r.partId === p.id && r.status === 'reservada')
          .reduce((s, r) => s + r.quantity, 0);
        const daysWithoutMove = p.lastMovementAt
          ? Math.floor((now.getTime() - new Date(p.lastMovementAt).getTime()) / 86400000)
          : 999;
        const abcInfo = abcMap.get(p.id);
        return {
          ...p,
          reservedQty,
          availableBalance: round2(Math.max(0, p.balance - reservedQty)),
          totalStockValue: round2(p.balance * p.unitCost),
          isBelowMin: p.balance <= p.minStock,
          daysWithoutMove,
          sharePercent: abcInfo?.sharePercent || 0,
        };
      });

    const movements = db.stockMovements
      .filter((m) => m.companyId === companyId)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 60)
      .map((m) => {
        const part = db.parts.find((p) => p.id === m.partId);
        const wo = db.workOrders.find((w) => w.id === m.workOrderId);
        const user = db.users.find((u) => u.id === m.userId);
        return {
          ...m,
          partCode: part?.code || '—',
          partDescription: part?.description || '—',
          partUnit: part?.unit || 'UN',
          workOrderCode: wo?.code || null,
          userName: user?.name || 'Sistema',
        };
      });

    const reservations = db.partReservations
      .filter((r) => r.companyId === companyId && r.status === 'reservada')
      .map((r) => {
        const part = db.parts.find((p) => p.id === r.partId);
        const wo = db.workOrders.find((w) => w.id === r.workOrderId);
        return {
          ...r,
          partCode: part?.code || '—',
          partDescription: part?.description || '—',
          workOrderCode: wo?.code || '—',
        };
      });

    res.json({ parts, movements, reservations });
  });

  router.post('/parts', requirePermission('estoque', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<Part>;
    if (!body.code?.trim() || !body.description?.trim()) {
      res.status(400).json({ error: 'Código e descrição da peça são obrigatórios.' });
      return;
    }
    const id = nextId(db.parts);
    const created: Part = {
      id,
      companyId: getTenantId(req),
      code: body.code.trim().toUpperCase(),
      description: body.description.trim(),
      unit: body.unit?.trim() || 'UN',
      manufacturer: body.manufacturer?.trim() || '',
      unitCost: Number(body.unitCost || 0),
      physicalLocation: body.physicalLocation?.trim() || 'ALMOX-GERAL',
      balance: Number(body.balance || 0),
      minStock: Number(body.minStock || 1),
      maxStock: Number(body.maxStock || 10),
      reorderPoint: Number(body.reorderPoint || 2),
      abcClass: body.abcClass || 'C',
      lastMovementAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.parts.push(created);
    syncAbcClasses(db);
    appendAudit(req.auth!.user, 'parts', id, 'create', `Peça ${created.code} cadastrada`);
    saveDb();
    res.status(201).json({ part: created });
  });

  router.put('/parts/:id', requirePermission('estoque', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const part = db.parts.find((p) => p.id === id && !p.deletedAt && p.companyId === getTenantId(req));
    if (!part) {
      res.status(404).json({ error: 'Peça não encontrada.' });
      return;
    }
    const body = req.body as Partial<Part>;
    if (body.code !== undefined) part.code = body.code.trim().toUpperCase();
    if (body.description !== undefined) part.description = body.description.trim();
    if (body.unit !== undefined) part.unit = body.unit;
    if (body.manufacturer !== undefined) part.manufacturer = body.manufacturer;
    if (body.unitCost !== undefined) part.unitCost = Number(body.unitCost);
    if (body.physicalLocation !== undefined) part.physicalLocation = body.physicalLocation;
    if (body.minStock !== undefined) part.minStock = Number(body.minStock);
    if (body.maxStock !== undefined) part.maxStock = Number(body.maxStock);
    if (body.reorderPoint !== undefined) part.reorderPoint = Number(body.reorderPoint);

    syncAbcClasses(db);
    appendAudit(req.auth!.user, 'parts', id, 'update', `Peça ${part.code} atualizada`);
    saveDb();
    res.json({ part });
  });

  router.post('/parts/:id/movements', requirePermission('estoque', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const part = db.parts.find((p) => p.id === id && !p.deletedAt && p.companyId === getTenantId(req));
    if (!part) {
      res.status(404).json({ error: 'Peça não encontrada.' });
      return;
    }
    const { movementType, quantity, unitCost, workOrderId, notes } = req.body as {
      movementType?: 'entrada' | 'saida_os' | 'devolucao' | 'ajuste';
      quantity?: number;
      unitCost?: number;
      workOrderId?: number | null;
      notes?: string;
    };
    const qty = Number(quantity || 0);
    if (!movementType || (movementType !== 'ajuste' && qty <= 0) || (movementType === 'ajuste' && qty < 0)) {
      res.status(400).json({ error: 'Quantidade inválida para movimentação.' });
      return;
    }

    if (movementType === 'saida_os' && part.balance < qty) {
      res.status(400).json({ error: `Saldo insuficiente (${part.balance} ${part.unit}).` });
      return;
    }

    if (movementType === 'entrada' || movementType === 'devolucao') {
      part.balance = round2(part.balance + qty);
      if (unitCost && Number(unitCost) > 0) part.unitCost = Number(unitCost);
    } else if (movementType === 'saida_os') {
      part.balance = round2(part.balance - qty);
    } else if (movementType === 'ajuste') {
      part.balance = round2(qty);
    }

    const now = new Date().toISOString();
    part.lastMovementAt = now;

    const movement = {
      id: nextId(db.stockMovements),
      companyId: getTenantId(req),
      partId: part.id,
      workOrderId: workOrderId ? Number(workOrderId) : null,
      userId: req.auth!.user.id,
      movementType,
      quantity: qty,
      unitCost: Number(unitCost || part.unitCost),
      notes: notes?.trim() || `Movimentação (${movementType})`,
      createdAt: now,
    };
    db.stockMovements.push(movement);

    if (workOrderId) {
      const wo = db.workOrders.find((w) => w.id === Number(workOrderId) && w.companyId === getTenantId(req));
      if (wo) recalculateOrder(db, wo);
    }

    emitLowStockNotification(db, part);
    if (part.balance <= part.minStock) emitWebhook(db, getTenantId(req), 'stock.low', { partId: part.id, code: part.code, balance: part.balance, minStock: part.minStock });
    syncAbcClasses(db);
    appendAudit(req.auth!.user, 'stock_movements', movement.id, 'create', `${movementType} de ${qty} ${part.unit} em ${part.code}`);
    saveDb();
    res.status(201).json({ movement, part });
  });

  router.post('/parts/reservations', requirePermission('estoque', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { partId, workOrderId, quantity } = req.body as {
      partId?: number;
      workOrderId?: number;
      quantity?: number;
    };
    if (!partId || !workOrderId || !quantity || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Informe peça, OS e quantidade para reserva.' });
      return;
    }
    const tenantId = getTenantId(req);
    const reservedPart = db.parts.find((part) => part.id === Number(partId) && !part.deletedAt && part.companyId === tenantId);
    const reservedOrder = db.workOrders.find((wo) => wo.id === Number(workOrderId) && !wo.deletedAt && wo.companyId === tenantId);
    if (!reservedPart || !reservedOrder) {
      res.status(404).json({ error: 'Peça ou ordem de serviço não encontrada nesta empresa.' });
      return;
    }
    const reservation = {
      companyId: tenantId,
      id: nextId(db.partReservations),
      partId: Number(partId),
      workOrderId: Number(workOrderId),
      quantity: Number(quantity),
      status: 'reservada' as const,
      createdAt: new Date().toISOString(),
    };
    db.partReservations.push(reservation);
    appendAudit(req.auth!.user, 'part_reservations', reservation.id, 'create', `Reserva de ${quantity} un para OS #${workOrderId}`);
    saveDb();
    res.status(201).json({ reservation });
  });

  router.delete('/parts/:id', requirePermission('estoque', 'delete'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const part = db.parts.find((p) => p.id === id && !p.deletedAt && p.companyId === getTenantId(req));
    if (!part) {
      res.status(404).json({ error: 'Peça não encontrada.' });
      return;
    }
    part.deletedAt = new Date().toISOString();
    appendAudit(req.auth!.user, 'parts', id, 'delete', `Exclusão lógica da peça ${part.code}`);
    saveDb();
    res.json({ ok: true });
  });

  // =========================================================================
  // 7. COMPRAS & FORNECEDORES
  // =========================================================================
  router.get('/purchases', requirePermission('compras', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const parts = getActiveParts(db, companyId);
    const openPurchasePartIds = new Set(
      db.purchaseRequests
        .filter((pr) => !pr.deletedAt && pr.companyId === companyId && pr.status !== 'concluido')
        .map((pr) => pr.partId),
    );

    const suggestions = parts
      .filter((p) => p.balance <= p.minStock && !openPurchasePartIds.has(p.id))
      .map((p) => ({
        partId: p.id,
        partCode: p.code,
        partDescription: p.description,
        balance: p.balance,
        minStock: p.minStock,
        suggestedQty: Math.max(1, p.maxStock - p.balance),
        unitCost: p.unitCost,
      }));

    const requests = db.purchaseRequests
      .filter((pr) => !pr.deletedAt && pr.companyId === companyId)
      .sort((a, b) => b.id - a.id)
      .map((pr) => {
        const part = parts.find((p) => p.id === pr.partId);
        const supplier = db.suppliers.find((s) => s.id === pr.supplierId);
        const wo = db.workOrders.find((w) => w.id === pr.workOrderId);
        const reqUser = db.users.find((u) => u.id === pr.requesterId);
        return {
          ...pr,
          partCode: part?.code || '—',
          partDescription: part?.description || '—',
          partUnit: part?.unit || 'UN',
          supplierName: supplier?.name || 'A definir na cotação',
          workOrderCode: wo?.code || null,
          requesterName: reqUser?.name || 'Sistema',
        };
      });

    res.json({
      purchaseRequests: requests,
      suggestions,
      suppliers: db.suppliers.filter((s) => !s.deletedAt && s.companyId === companyId),
      parts,
    });
  });

  router.post('/purchases', requirePermission('compras', 'create'), requireFeature('compras'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { partId, workOrderId, supplierId, quantity, unitPrice, notes } = req.body as {
      partId?: number;
      workOrderId?: number | null;
      supplierId?: number | null;
      quantity?: number;
      unitPrice?: number;
      notes?: string;
    };
    const part = db.parts.find((p) => p.id === Number(partId) && !p.deletedAt && p.companyId === getTenantId(req));
    if (!part || !quantity || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Selecione uma peça válida e quantidade maior que zero.' });
      return;
    }
    const id = nextId(db.purchaseRequests);
    const code = `PC-${String(id).padStart(4, '0')}`;
    const price = Number(unitPrice ?? part.unitCost);
    const qty = Number(quantity);
    const now = new Date().toISOString();
    const created = {
      id,
      companyId: getTenantId(req),
      code,
      partId: part.id,
      workOrderId: workOrderId ? Number(workOrderId) : null,
      supplierId: supplierId ? Number(supplierId) : null,
      requesterId: req.auth!.user.id,
      quantity: qty,
      unitPrice: round2(price),
      totalPrice: round2(qty * price),
      status: 'solicitacao' as PurchaseStatus,
      notes: notes?.trim() || `Solicitação de compra para ${part.code}`,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    db.purchaseRequests.push(created);
    appendAudit(req.auth!.user, 'purchase_requests', id, 'create', `Pedido de compra ${code} aberto`);
    saveDb();
    res.status(201).json({ purchaseRequest: created });
  });

  router.patch('/purchases/:id/status', requirePermission('compras', 'edit'), requireFeature('aprovar_compras'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const pr = db.purchaseRequests.find((p) => p.id === id && !p.deletedAt && p.companyId === getTenantId(req));
    if (!pr) {
      res.status(404).json({ error: 'Solicitação de compra não encontrada.' });
      return;
    }
    const { status, supplierId, unitPrice } = req.body as {
      status?: PurchaseStatus;
      supplierId?: number;
      unitPrice?: number;
    };
    if (!status) {
      res.status(400).json({ error: 'Informe o novo status da compra.' });
      return;
    }
    const prevStatus = pr.status;
    if (supplierId !== undefined) pr.supplierId = supplierId ? Number(supplierId) : null;
    if (unitPrice !== undefined) {
      pr.unitPrice = round2(Number(unitPrice));
      pr.totalPrice = round2(pr.quantity * pr.unitPrice);
    }
    pr.status = status;
    pr.updatedAt = new Date().toISOString();

    // Entrada automática no estoque ao receber!
    if (
      (status === 'recebimento' || status === 'concluido') &&
      prevStatus !== 'recebimento' &&
      prevStatus !== 'concluido'
    ) {
      const part = db.parts.find((p) => p.id === pr.partId);
      if (part) {
        part.balance = round2(part.balance + pr.quantity);
        if (pr.unitPrice > 0) part.unitCost = pr.unitPrice;
        part.lastMovementAt = pr.updatedAt;
        db.stockMovements.push({
          id: nextId(db.stockMovements),
          companyId: getTenantId(req),
          partId: part.id,
          workOrderId: pr.workOrderId,
          userId: req.auth!.user.id,
          movementType: 'entrada',
          quantity: pr.quantity,
          unitCost: pr.unitPrice,
          notes: `Recebimento automático do pedido ${pr.code}`,
          createdAt: pr.updatedAt,
        });
        syncAbcClasses(db);
      }
    }

    appendAudit(req.auth!.user, 'purchase_requests', id, 'status', `Compra ${pr.code} movida para ${status}`);
    saveDb();
    res.json({ purchaseRequest: pr });
  });

  router.post('/suppliers', requirePermission('compras', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { name, cnpj, contactName, phone, email, avgLeadTimeDays, rating } = req.body as {
      name?: string;
      cnpj?: string;
      contactName?: string;
      phone?: string;
      email?: string;
      avgLeadTimeDays?: number;
      rating?: number;
    };
    if (!name?.trim() || !cnpj?.trim()) {
      res.status(400).json({ error: 'Razão social e CNPJ do fornecedor são obrigatórios.' });
      return;
    }
    const supplier = {
      id: nextId(db.suppliers),
      companyId: getTenantId(req),
      name: name.trim(),
      cnpj: cnpj.trim(),
      contactName: contactName?.trim() || 'Comercial',
      phone: phone?.trim() || '',
      email: email?.trim() || '',
      avgLeadTimeDays: Number(avgLeadTimeDays || 5),
      rating: Number(rating || 4.5),
      deletedAt: null,
    };
    db.suppliers.push(supplier);
    appendAudit(req.auth!.user, 'suppliers', supplier.id, 'create', `Fornecedor ${supplier.name} cadastrado`);
    saveDb();
    res.status(201).json({ supplier });
  });

  // =========================================================================
  // 8. EQUIPE TÉCNICA
  // =========================================================================
  router.get('/team', requirePermission('equipe', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const now = nowInSaoPaulo();
    const orders = getActiveOrders(db, companyId);

    const technicians = db.technicians
      .filter((t) => !t.deletedAt && t.companyId === companyId)
      .map((t) => {
        const spec = db.specialties.find((s) => s.id === t.specialtyId);
        const assignedOrders = orders.filter(
          (w) => w.responsibleId === t.id && w.status !== 'concluida' && w.status !== 'cancelada',
        );
        const completedCount = orders.filter(
          (w) => w.responsibleId === t.id && w.status === 'concluida',
        ).length;
        const workloadHours = round2(
          assignedOrders.reduce((s, w) => s + Number(w.estimatedHours || 0), 0),
        );
        const certs = db.technicianCertifications
          .filter((c) => !c.deletedAt && c.technicianId === t.id)
          .map((c) => {
            const daysLeft = Math.ceil((new Date(c.expiresAt).getTime() - now.getTime()) / 86400000);
            return {
              ...c,
              daysLeft,
              certStatus: daysLeft < 0 ? 'vencida' : daysLeft <= 30 ? 'vencendo' : 'valida',
            };
          });
        return {
          ...t,
          specialtyName: spec?.name || '—',
          openOrdersCount: assignedOrders.length,
          completedOrdersCount: completedCount,
          workloadHours,
          certifications: certs,
        };
      });

    const schedules = db.onCallSchedules
      .filter((s) => !s.deletedAt && s.companyId === companyId)
      .map((s) => ({
        ...s,
        technicianName: db.technicians.find((t) => t.id === s.technicianId)?.name || '—',
      }));

    res.json({
      technicians,
      schedules,
      specialties: db.specialties.filter((s) => !s.deletedAt && s.companyId === companyId),
    });
  });

  router.post('/team/technicians', requirePermission('equipe', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { name, registrationCode, specialtyId, shift, hourlyCost, skills } = req.body as {
      name?: string;
      registrationCode?: string;
      specialtyId?: number;
      shift?: '1º Turno' | '2º Turno' | '3º Turno' | 'Administrativo';
      hourlyCost?: number;
      skills?: string[];
    };
    if (!name?.trim() || !registrationCode?.trim()) {
      res.status(400).json({ error: 'Nome e matrícula do técnico são obrigatórios.' });
      return;
    }
    const created = {
      id: nextId(db.technicians),
      companyId: getTenantId(req),
      userId: null,
      specialtyId: Number(specialtyId || 1),
      name: name.trim(),
      registrationCode: registrationCode.trim().toUpperCase(),
      shift: shift || '1º Turno',
      hourlyCost: Number(hourlyCost || 65),
      skills: Array.isArray(skills) ? skills : [],
      active: true,
      deletedAt: null,
    };
    db.technicians.push(created);
    appendAudit(req.auth!.user, 'technicians', created.id, 'create', `Técnico ${created.name} cadastrado`);
    saveDb();
    res.status(201).json({ technician: created });
  });

  router.post('/team/certifications', requirePermission('equipe', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { technicianId, name, code, issuedAt, expiresAt } = req.body as {
      technicianId?: number;
      name?: string;
      code?: string;
      issuedAt?: string;
      expiresAt?: string;
    };
    if (!technicianId || !name?.trim() || !expiresAt) {
      res.status(400).json({ error: 'Técnico, certificação e data de vencimento são obrigatórios.' });
      return;
    }
    const cert = {
      id: nextId(db.technicianCertifications),
      companyId: getTenantId(req),
      technicianId: Number(technicianId),
      name: name.trim(),
      code: code?.trim() || 'CERT',
      issuedAt: issuedAt || new Date().toISOString().slice(0, 10),
      expiresAt,
      deletedAt: null,
    };
    db.technicianCertifications.push(cert);
    const tech = db.technicians.find((t) => t.id === cert.technicianId);
    if (tech) {
      emitCertificationNotification(db, cert, tech);
    }
    appendAudit(req.auth!.user, 'technician_certifications', cert.id, 'create', `Certificação ${cert.code} adicionada`);
    saveDb();
    res.status(201).json({ certification: cert });
  });

  router.post('/team/schedules', requirePermission('equipe', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { technicianId, startDate, endDate, shift, notes } = req.body as {
      technicianId?: number;
      startDate?: string;
      endDate?: string;
      shift?: string;
      notes?: string;
    };
    if (!technicianId || !startDate || !endDate) {
      res.status(400).json({ error: 'Técnico, início e fim do plantão são obrigatórios.' });
      return;
    }
    const sched = {
      id: nextId(db.onCallSchedules),
      companyId: getTenantId(req),
      technicianId: Number(technicianId),
      startDate,
      endDate,
      shift: shift?.trim() || 'Plantão Fim de Semana',
      notes: notes?.trim() || '',
      deletedAt: null,
    };
    db.onCallSchedules.push(sched);
    appendAudit(req.auth!.user, 'on_call_schedules', sched.id, 'create', `Escala de plantão criada`);
    saveDb();
    res.status(201).json({ schedule: sched });
  });

  // =========================================================================
  // 9. INDICADORES E CONFIABILIDADE
  // =========================================================================
  router.get('/reliability', requirePermission('indicadores', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const { areaId, assetId, startDate, endDate } = req.query as Record<string, string>;
    const assets = getActiveAssets(db, companyId).filter((a) => a.hierarchyLevel === 'maquina');

    const filteredAssets = assets.filter((a) => {
      if (areaId && a.areaId !== Number(areaId)) return false;
      if (assetId && a.id !== Number(assetId)) return false;
      return true;
    });
    const assetIdSet = new Set(filteredAssets.map((a) => a.id));

    const filteredOrders = getActiveOrders(db, companyId).filter((w) => {
      if (!assetIdSet.has(w.assetId)) return false;
      if (startDate && w.openedAt.slice(0, 10) < startDate) return false;
      if (endDate && w.openedAt.slice(0, 10) > endDate) return false;
      return true;
    });

    const filteredPlans = db.preventivePlans.filter(
      (p) => !p.deletedAt && p.companyId === companyId && assetIdSet.has(p.assetId),
    );
    const operatingHours = filteredAssets.reduce((s, a) => s + Number(a.operatingHours || 0), 0);
    const summary = calculateReliabilityMetrics(
      filteredOrders,
      filteredPlans,
      Math.max(400, operatingHours * 0.08),
      nowInSaoPaulo(),
    );

    const byAsset = filteredAssets.map((a) => {
      const aOrders = filteredOrders.filter((w) => w.assetId === a.id);
      const m = calculateReliabilityMetrics(
        aOrders,
        filteredPlans.filter((p) => p.assetId === a.id),
        Math.max(120, a.operatingHours * 0.08),
        nowInSaoPaulo(),
      );
      const totalCost = round2(aOrders.reduce((s, w) => s + w.totalCost, 0));
      const area = db.areas.find((ar) => ar.id === a.areaId);
      return {
        assetId: a.id,
        tag: a.tag,
        name: a.name,
        areaName: area?.name || '—',
        ...m,
        totalCost,
      };
    });

    const causeMap = new Map<string, number>();
    for (const w of filteredOrders) {
      if (w.rootCause) {
        causeMap.set(w.rootCause, (causeMap.get(w.rootCause) || 0) + 1);
      }
    }
    const causePareto = Array.from(causeMap.entries())
      .map(([cause, count]) => ({ cause, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const analyses = db.failureAnalyses
      .filter((fa) => !fa.deletedAt && fa.companyId === companyId)
      .map((fa) => {
        const asset = assets.find((a) => a.id === fa.assetId);
        const resp = db.users.find((u) => u.id === fa.responsibleId);
        const wo = db.workOrders.find((w) => w.id === fa.workOrderId);
        return {
          ...fa,
          assetTag: asset?.tag || '—',
          assetName: asset?.name || '—',
          responsibleName: resp?.name || '—',
          workOrderCode: wo?.code || null,
        };
      });

    res.json({
      summary,
      byAsset,
      causePareto,
      analyses,
      areas: db.areas.filter((a) => !a.deletedAt && a.companyId === companyId),
      assets,
    });
  });

  router.get('/reliability/panel', requirePermission('indicadores', 'view'), (req: AuthedRequest, res) => {
    const company = requireTenant(req, res); if (!company) return;
    res.json(buildReliabilityPanel(getDb(), company.id));
  });

  router.post('/reliability/analyses', requirePermission('indicadores', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<FailureAnalysis>;
    if (!body.assetId || !body.problemStatement?.trim()) {
      res.status(400).json({ error: 'Equipamento e descrição do problema são obrigatórios.' });
      return;
    }
    const id = nextId(db.failureAnalyses);
    const code = `AF-${String(id).padStart(4, '0')}`;
    const created: FailureAnalysis = {
      id,
      companyId: getTenantId(req),
      code,
      workOrderId: body.workOrderId ?? null,
      assetId: Number(body.assetId),
      responsibleId: req.auth!.user.id,
      problemStatement: body.problemStatement.trim(),
      whys: Array.isArray(body.whys) ? body.whys : ['', '', '', '', ''],
      actionPlans: Array.isArray(body.actionPlans) ? body.actionPlans : [],
      status: body.status || 'em_andamento',
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.failureAnalyses.push(created);
    appendAudit(req.auth!.user, 'failure_analyses', id, 'create', `Análise 5 Porquês ${code} criada`);
    saveDb();
    res.status(201).json({ analysis: created });
  });

  router.put('/reliability/analyses/:id', requirePermission('indicadores', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const fa = db.failureAnalyses.find((f) => f.id === id && !f.deletedAt && f.companyId === getTenantId(req));
    if (!fa) {
      res.status(404).json({ error: 'Análise de falha não encontrada.' });
      return;
    }
    const body = req.body as Partial<FailureAnalysis>;
    if (body.problemStatement !== undefined) fa.problemStatement = body.problemStatement;
    if (body.whys !== undefined) fa.whys = body.whys;
    if (body.actionPlans !== undefined) fa.actionPlans = body.actionPlans;
    if (body.status !== undefined) fa.status = body.status;
    appendAudit(req.auth!.user, 'failure_analyses', id, 'update', `Análise ${fa.code} atualizada`);
    saveDb();
    res.json({ analysis: fa });
  });

  // =========================================================================
  // 10. TPM / MELHORIA CONTÍNUA
  // =========================================================================
  router.get('/tpm', requirePermission('tpm', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const assets = getActiveAssets(db, companyId);
    const tags = db.tpmTags
      .filter((t) => !t.deletedAt && t.companyId === companyId)
      .map((t) => ({
        ...t,
        assetTag: assets.find((a) => a.id === t.assetId)?.tag || '—',
        assetName: assets.find((a) => a.id === t.assetId)?.name || '—',
        reporterName: db.users.find((u) => u.id === t.reporterId)?.name || '—',
      }));
    const routines = db.tpmAutonomousRoutines
      .filter((r) => !r.deletedAt && r.companyId === companyId)
      .map((r) => ({
        ...r,
        assetTag: assets.find((a) => a.id === r.assetId)?.tag || '—',
        assetName: assets.find((a) => a.id === r.assetId)?.name || '—',
      }));
    const opls = db.tpmOpls
      .filter((o) => !o.deletedAt && o.companyId === companyId)
      .map((o) => ({
        ...o,
        assetTag: assets.find((a) => a.id === o.assetId)?.tag || 'Geral',
        authorName: db.users.find((u) => u.id === o.authorId)?.name || '—',
      }));

    res.json({ tags, routines, opls });
  });

  router.post('/tpm/tags', requirePermission('tpm', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { assetId, tagColor, category, description, photoUrl } = req.body as {
      assetId?: number;
      tagColor?: 'vermelha' | 'azul' | 'amarela';
      category?: string;
      description?: string;
      photoUrl?: string;
    };
    if (!assetId || !description?.trim()) {
      res.status(400).json({ error: 'Equipamento e descrição da anomalia são obrigatórios.' });
      return;
    }
    const id = nextId(db.tpmTags);
    const code = `ETQ-${String(id).padStart(3, '0')}`;
    const tag = {
      id,
      companyId: getTenantId(req),
      code,
      assetId: Number(assetId),
      reporterId: req.auth!.user.id,
      assignedToId: null,
      tagColor: tagColor || 'azul',
      category: category?.trim() || 'Limpeza / Inspeção',
      description: description.trim(),
      photoUrl: photoUrl || '',
      status: 'aberta' as const,
      correctiveAction: '',
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.tpmTags.push(tag);
    appendAudit(req.auth!.user, 'tpm_tags', id, 'create', `Etiqueta TPM ${code} registrada`);
    saveDb();
    res.status(201).json({ tag });
  });

  router.patch('/tpm/tags/:id', requirePermission('tpm', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const tag = db.tpmTags.find((t) => t.id === id && !t.deletedAt && t.companyId === getTenantId(req));
    if (!tag) {
      res.status(404).json({ error: 'Etiqueta não encontrada.' });
      return;
    }
    const { status, correctiveAction } = req.body as {
      status?: 'aberta' | 'em_tratamento' | 'resolvida';
      correctiveAction?: string;
    };
    if (status) tag.status = status;
    if (correctiveAction !== undefined) tag.correctiveAction = correctiveAction;
    appendAudit(req.auth!.user, 'tpm_tags', id, 'update', `Etiqueta ${tag.code} atualizada para ${tag.status}`);
    saveDb();
    res.json({ tag });
  });

  router.post('/tpm/routines/:id/execute', requirePermission('tpm', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const routine = db.tpmAutonomousRoutines.find((r) => r.id === id && !r.deletedAt && r.companyId === getTenantId(req));
    if (!routine) {
      res.status(404).json({ error: 'Rotina autônoma não encontrada.' });
      return;
    }
    const { lilaSteps } = req.body as { lilaSteps?: typeof routine.lilaSteps };
    if (Array.isArray(lilaSteps)) {
      routine.lilaSteps = lilaSteps;
    }
    routine.lastExecutedAt = new Date().toISOString();
    routine.executorId = req.auth!.user.id;
    appendAudit(req.auth!.user, 'tpm_routines', id, 'update', `Rotina autônoma ${routine.title} executada`);
    saveDb();
    res.json({ routine });
  });

  router.post('/tpm/opls', requirePermission('tpm', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const { assetId, title, category, keyPoint, description, safetyAlert } = req.body as {
      assetId?: number | null;
      title?: string;
      category?: 'conhecimento_basico' | 'caso_melhoria' | 'caso_problema';
      keyPoint?: string;
      description?: string;
      safetyAlert?: string;
    };
    if (!title?.trim() || !keyPoint?.trim()) {
      res.status(400).json({ error: 'Título e ponto-chave da OPL são obrigatórios.' });
      return;
    }
    const id = nextId(db.tpmOpls);
    const code = `OPL-${String(id).padStart(3, '0')}`;
    const opl = {
      id,
      companyId: getTenantId(req),
      code,
      assetId: assetId ? Number(assetId) : null,
      authorId: req.auth!.user.id,
      title: title.trim(),
      category: category || 'conhecimento_basico',
      keyPoint: keyPoint.trim(),
      description: description?.trim() || '',
      safetyAlert: safetyAlert?.trim() || '',
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.tpmOpls.push(opl);
    appendAudit(req.auth!.user, 'tpm_opls', id, 'create', `OPL ${code} cadastrada`);
    saveDb();
    res.status(201).json({ opl });
  });

  // =========================================================================
  // 11. ADMINISTRAÇÃO
  // =========================================================================
  router.get('/admin/overview', requirePermission('administracao', 'view'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    res.json({
      users: db.users
        .filter((u) => !u.deletedAt && u.companyId === companyId)
        .map((u) => sanitizeUser(u, db.profiles.find((p) => p.id === u.profileId))),
      profiles: db.profiles.filter((p) => p.slug !== 'super_admin' || req.auth!.user.isSuperAdmin),
      areas: db.areas.filter((a) => !a.deletedAt && a.companyId === companyId),
      costCenters: db.costCenters.filter((c) => !c.deletedAt && c.companyId === companyId),
      specialties: db.specialties.filter((s) => !s.deletedAt && s.companyId === companyId),
      failureTypes: db.failureTypes.filter((f) => !f.deletedAt && f.companyId === companyId),
      failureCauses: db.failureCauses.filter((f) => !f.deletedAt && f.companyId === companyId),
      auditLogs: db.auditLogs.filter((l) => l.companyId === companyId).slice(0, 120),
      company: company ? sanitizeCompanyForClient(company, db) : null,
    });
  });

  router.post('/admin/users', requirePermission('administracao', 'create'), requireFeature('gerenciar_usuarios'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const company = db.companies.find((c) => c.id === companyId);
    const plan = company ? db.subscriptionPlans.find((p) => p.id === company.planId) : undefined;
    if (plan) {
      const currentUsers = db.users.filter((u) => !u.deletedAt && u.companyId === companyId).length;
      if (currentUsers >= plan.maxUsers) {
        res.status(403).json({
          error: `Limite de usuários do plano ${plan.name} atingido (${plan.maxUsers}). Solicite upgrade de plano.`,
        });
        return;
      }
    }

    const { name, email, password, profileId, department, username } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      profileId?: number;
      department?: string;
      username?: string;
    };
    if (!name?.trim() || !email?.trim() || !password || validateStrongPassword(password)) {
      res.status(400).json({ error: 'Nome, e-mail e senha forte (mínimo 8 caracteres, letras e números) são obrigatórios.' });
      return;
    }
    const normalized = email.trim().toLowerCase();
    if (db.users.some((u) => !u.deletedAt && u.email.toLowerCase() === normalized)) {
      res.status(400).json({ error: 'Já existe um usuário ativo com este e-mail.' });
      return;
    }
    const targetProf = db.profiles.find((p) => p.id === Number(profileId || 6));
    if (targetProf?.slug === 'super_admin' && !req.auth!.user.isSuperAdmin) {
      res.status(403).json({ error: 'Apenas Super Administrador pode atribuir este perfil.' });
      return;
    }
    const normalizedUsername = (username?.trim() || normalized.split('@')[0]).toLowerCase();
    if (db.users.some((u) => !u.deletedAt && u.companyId === companyId
      && (u.username || u.email.split('@')[0]).toLowerCase() === normalizedUsername)) {
      res.status(400).json({ error: 'Já existe um usuário com este nome de usuário nesta empresa.' });
      return;
    }
    const id = nextId(db.users);
    const created = {
      id,
      companyId,
      profileId: Number(profileId || 6),
      name: name.trim(),
      email: normalized,
      username: normalizedUsername,
      featurePermissions: {},
      unitIds: [] as number[],
      passwordHash: hashPassword(password),
      department: department?.trim() || 'Manutenção',
      active: true,
      notificationPreferences: defaultNotificationPreferences(),
      createdAt: new Date().toISOString(),
      deletedAt: null,
    };
    db.users.push(created);
    appendAudit(req.auth!.user, 'users', id, 'create', `Usuário ${created.email} criado`);
    saveDb();
    res.status(201).json({ user: sanitizeUser(created, targetProf) });
  });

  router.put('/admin/users/:id', requirePermission('administracao', 'edit'), requireFeature('gerenciar_usuarios'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    const user = db.users.find((u) => u.id === id && !u.deletedAt && (u.companyId === companyId || req.auth!.user.isSuperAdmin));
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    if (user.isSuperAdmin) {
      res.status(403).json({ error: 'A conta do dono do sistema não pode ser alterada por aqui.' });
      return;
    }
    const { name, profileId, department, active, password } = req.body as {
      name?: string;
      profileId?: number;
      department?: string;
      active?: boolean;
      password?: string;
    };
    if (profileId !== undefined) {
      const targetProf = db.profiles.find((prof) => prof.id === Number(profileId));
      if (!targetProf || targetProf.slug === 'super_admin') {
        res.status(403).json({ error: 'Perfil inválido para usuário de empresa.' });
        return;
      }
      user.profileId = Number(profileId);
    }
    if (password) {
      const passwordError = validateStrongPassword(password);
      if (passwordError) {
        res.status(400).json({ error: passwordError });
        return;
      }
    }
    if (name !== undefined) user.name = name.trim();
    if (department !== undefined) user.department = department.trim();
    if (active !== undefined) user.active = Boolean(active);
    if (password) {
      user.passwordHash = hashPassword(password);
      user.mustChangePassword = true;
      user.temporaryPasswordExpiresAt = null;
    }

    appendAudit(req.auth!.user, 'users', id, 'update', `Usuário ${user.email} atualizado`);
    saveDb();
    const prof = db.profiles.find((p) => p.id === user.profileId);
    res.json({ user: sanitizeUser(user, prof) });
  });

  router.delete('/admin/users/:id', requirePermission('administracao', 'delete'), requireFeature('gerenciar_usuarios'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const id = Number(req.params.id);
    if (id === req.auth!.user.id) {
      res.status(400).json({ error: 'Você não pode excluir sua própria conta logada.' });
      return;
    }
    const user = db.users.find((u) => u.id === id && !u.deletedAt && (u.companyId === companyId || req.auth!.user.isSuperAdmin));
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    if (user.isSuperAdmin) {
      res.status(403).json({ error: 'A conta do dono do sistema não pode ser excluída.' });
      return;
    }
    user.deletedAt = new Date().toISOString();
    user.active = false;
    appendAudit(req.auth!.user, 'users', id, 'delete', `Exclusão lógica do usuário ${user.email}`);
    saveDb();
    res.json({ ok: true });
  });

  router.put('/admin/profiles/:id/permissions', requirePermission('administracao', 'edit'), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const prof = db.profiles.find((p) => p.id === id);
    if (!prof) {
      res.status(404).json({ error: 'Perfil não encontrado.' });
      return;
    }
    const { permissions } = req.body as { permissions?: Record<ModuleKey, ModulePermission> };
    if (permissions) {
      prof.permissions = permissions;
      appendAudit(req.auth!.user, 'profiles', id, 'update', `Permissões do perfil ${prof.name} atualizadas`);
      saveDb();
    }
    res.json({ profile: prof });
  });

  router.post('/admin/catalogs/:type', requirePermission('administracao', 'create'), (req: AuthedRequest, res) => {
    const db = getDb();
    const companyId = getTenantId(req);
    const type = req.params.type;
    const { code, name, description, category, areaId, monthlyBudget } = req.body as {
      code?: string;
      name?: string;
      description?: string;
      category?: string;
      areaId?: number;
      monthlyBudget?: number;
    };
    if (!code?.trim() || !name?.trim()) {
      res.status(400).json({ error: 'Código e nome são obrigatórios.' });
      return;
    }

    if (type === 'areas') {
      const item = { id: nextId(db.areas), companyId, code: code.trim().toUpperCase(), name: name.trim(), description: description || '', deletedAt: null };
      db.areas.push(item);
      appendAudit(req.auth!.user, 'areas', item.id, 'create', `Área ${item.name} criada`);
      saveDb();
      res.status(201).json({ item });
      return;
    }
    if (type === 'costCenters') {
      const item = { id: nextId(db.costCenters), companyId, code: code.trim().toUpperCase(), name: name.trim(), areaId: areaId ? Number(areaId) : null, monthlyBudget: Number(monthlyBudget || 0), deletedAt: null };
      db.costCenters.push(item);
      appendAudit(req.auth!.user, 'cost_centers', item.id, 'create', `Centro de custo ${item.name} criado`);
      saveDb();
      res.status(201).json({ item });
      return;
    }
    if (type === 'specialties') {
      const item = { id: nextId(db.specialties), companyId, code: code.trim().toUpperCase(), name: name.trim(), deletedAt: null };
      db.specialties.push(item);
      appendAudit(req.auth!.user, 'specialties', item.id, 'create', `Especialidade ${item.name} criada`);
      saveDb();
      res.status(201).json({ item });
      return;
    }
    if (type === 'failureTypes') {
      const item = { id: nextId(db.failureTypes), companyId, code: code.trim().toUpperCase(), name: name.trim(), category: category || 'Geral', deletedAt: null };
      db.failureTypes.push(item);
      appendAudit(req.auth!.user, 'failure_types', item.id, 'create', `Tipo de falha ${item.name} criado`);
      saveDb();
      res.status(201).json({ item });
      return;
    }
    if (type === 'failureCauses') {
      const item = { id: nextId(db.failureCauses), companyId, code: code.trim().toUpperCase(), name: name.trim(), deletedAt: null };
      db.failureCauses.push(item);
      appendAudit(req.auth!.user, 'failure_causes', item.id, 'create', `Causa de falha ${item.name} criada`);
      saveDb();
      res.status(201).json({ item });
      return;
    }
    res.status(400).json({ error: 'Tipo de cadastro auxiliar inválido.' });
  });

  function runCsvImport(
    req: AuthedRequest,
    entity: 'assets' | 'parts',
    csvContent: string,
  ) {
    const db = getDb();
    const companyId = getTenantId(req);
    const lines = csvContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      return { error: 'O arquivo CSV precisa conter cabeçalho e ao menos uma linha de dados.', status: 400 as const };
    }

    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0]
      .split(sep)
      .map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
    const tipoColIdx = headers.findIndex((h) => h === 'tipo' || h === 'type' || h === 'tipo_equipamento');
    const eqTypes = db.equipmentTypes.filter((t) => !t.deletedAt && t.companyId === companyId);

    let imported = 0;
    const errors: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      if (entity === 'assets') {
        // Suporta tanto TAG;Nome;Tipo;Fabricante;Modelo;Localizacao;Criticidade quanto TAG;Nome;Fabricante;Modelo;Localizacao;Criticidade
        const tag = cols[0];
        const name = cols[1];
        const tipoName = tipoColIdx >= 0 ? cols[tipoColIdx] : '';
        const offset = tipoColIdx === 2 ? 1 : 0;
        const manufacturer = cols[2 + offset] || '';
        const model = cols[3 + offset] || '';
        const location = cols[4 + offset] || 'Planta Geral';
        const criticality = cols[5 + offset] || 'B';

        if (!tag || !name) {
          errors.push(`Linha ${i + 1}: TAG e Nome são obrigatórios.`);
          continue;
        }
        if (db.assets.some((a) => !a.deletedAt && a.companyId === companyId && a.tag.toUpperCase() === tag.toUpperCase())) {
          errors.push(`Linha ${i + 1}: TAG ${tag} já cadastrada.`);
          continue;
        }

        const matchedType = tipoName
          ? eqTypes.find((t) => t.name.toLowerCase() === tipoName.toLowerCase())
          : undefined;

        const id = nextId(db.assets);
        db.assets.push({
          id,
          companyId,
          equipmentTypeId: matchedType?.id ?? null,
          parentId: null,
          areaId: db.areas.find((a) => !a.deletedAt && a.companyId === companyId)?.id ?? null,
          costCenterId: null,
          responsibleId: req.auth!.user.id,
          hierarchyLevel: 'maquina',
          tag: tag.toUpperCase(),
          name,
          manufacturer,
          model,
          serialNumber: '',
          year: 2026,
          location,
          criticality: criticality === 'A' || criticality === 'C' ? criticality : 'B',
          status: 'operando',
          operatingHours: 0,
          acquisitionValue: 0,
          technicalSpecs: {},
          qrCodePayload: `disponzo://asset/${normalizeCompanyCode(db.companies.find((c) => c.id === companyId)?.accessCode || String(companyId))}/${tag.toUpperCase()}`,
          createdAt: new Date().toISOString(),
          deletedAt: null,
        });
        imported++;
      } else if (entity === 'parts') {
        const [code, description, unit, unitCost, balance, minStock, physicalLocation] = cols;
        if (!code || !description) {
          errors.push(`Linha ${i + 1}: Código e Descrição são obrigatórios.`);
          continue;
        }
        if (db.parts.some((p) => !p.deletedAt && p.companyId === companyId && p.code.toUpperCase() === code.toUpperCase())) {
          errors.push(`Linha ${i + 1}: Código ${code} já cadastrado.`);
          continue;
        }
        const id = nextId(db.parts);
        db.parts.push({
          id,
          companyId,
          code: code.toUpperCase(),
          description,
          unit: unit || 'UN',
          manufacturer: '',
          unitCost: Number((unitCost || '0').replace(',', '.')) || 0,
          physicalLocation: physicalLocation || 'ALMOX-IMP',
          balance: Number((balance || '0').replace(',', '.')) || 0,
          minStock: Number((minStock || '1').replace(',', '.')) || 1,
          maxStock: 20,
          reorderPoint: 3,
          abcClass: 'C',
          lastMovementAt: new Date().toISOString(),
          deletedAt: null,
        });
        imported++;
      }
    }

    if (entity === 'parts') syncAbcClasses(db);
    appendAudit(req.auth!.user, entity, 0, 'create', `Importação CSV: ${imported} registros em ${entity}`);
    saveDb();
    return { imported, errors, status: 200 as const };
  }

  router.post('/assets/import', requirePermission('ativos', 'create'), (req: AuthedRequest, res) => {
    const { csvContent } = req.body as { csvContent?: string };
    if (!csvContent?.trim()) {
      res.status(400).json({ error: 'Informe o conteúdo CSV para importação.' });
      return;
    }
    const result = runCsvImport(req, 'assets', csvContent);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ imported: result.imported, errors: result.errors });
  });

  router.post('/admin/import', requirePermission('administracao', 'create'), (req: AuthedRequest, res) => {
    const { entity, csvContent } = req.body as { entity?: 'assets' | 'parts'; csvContent?: string };
    if (!entity || !csvContent?.trim()) {
      res.status(400).json({ error: 'Informe o tipo de importação e o conteúdo CSV.' });
      return;
    }
    const result = runCsvImport(req, entity, csvContent);
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ imported: result.imported, errors: result.errors });
  });

  // =========================================================================
  // DISPONZO — permissoes individuais, PIN, tela do operador, agenda,
  // execucao pelo mecanico, reagendamento, recuperacao do dono, cadastros
  // (unidades/instrumentos/contratos), horimetro/sensor, relatorios/TV/
  // auditoria/exportacao/importacao previa/integracoes.
  // =========================================================================
  const isCompanyAdmin = (req: AuthedRequest) =>
    isOwnerReq(req) || req.auth!.profile.slug === 'admin';
  const canManageUsers = (req: AuthedRequest) =>
    isOwnerReq(req)
    || (req.auth!.profile.slug === 'admin' && userHasFeature(getDb(), req.auth!.user, 'gerenciar_usuarios'));
  const canWriteCatalog = (req: AuthedRequest) =>
    isOwnerReq(req)
    || (['admin', 'gestor', 'pcm'].includes(req.auth!.profile.slug)
      && (userHasFeature(getDb(), req.auth!.user, 'equipamentos')
        || userHasFeature(getDb(), req.auth!.user, 'gerenciar_usuarios')));

  // --- Permissoes individuais por pessoa -----------------------------------
  router.get('/admin/feature-permissions', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Apenas a conta principal (administrador) ou o dono gerenciam permissões.' });
      return;
    }
    const users = db.users
      .filter((u) => !u.deletedAt && u.companyId === company.id && !u.isSuperAdmin)
      .map((u) => {
        const profile = profileOf(db, u);
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          username: u.username || u.email.split('@')[0],
          profileSlug: profile?.slug,
          profileName: profile?.name,
          active: u.active,
          hasPin: Boolean(u.pinHash),
          base: profile ? baseFeaturesForProfile(profile.slug) : {},
          features: profile ? effectiveFeatures(u, profile) : {},
          adjustedKeys: Object.keys(u.featurePermissions ?? {}),
          unitIds: Array.isArray(u.unitIds) ? u.unitIds : [],
        };
      });
    res.json({
      catalog: FEATURE_CATALOG,
      users,
      units: db.companyUnits.filter((u) => !u.deletedAt && u.companyId === company.id),
    });
  });

  function featurePermissionTarget(req: AuthedRequest, res: express.Response) {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return null;
    if (!canManageUsers(req)) {
      res.status(403).json({ error: 'Apenas a conta principal (administrador) ou o dono gerenciam permissões.' });
      return null;
    }
    const target = db.users.find((u) => u.id === Number(req.params.id) && !u.deletedAt);
    if (target?.isSuperAdmin) {
      res.status(403).json({ error: 'As permissões do dono do sistema não podem ser alteradas.' });
      return null;
    }
    if (!target || target.companyId !== company.id) {
      res.status(404).json({ error: 'Usuário não encontrado nesta empresa.' });
      return null;
    }
    return { db, company, target };
  }

  router.put('/admin/users/:id/feature-permissions', (req: AuthedRequest, res) => {
    const ctx = featurePermissionTarget(req, res);
    if (!ctx) return;
    const { db, company, target } = ctx;
    const body = req.body as {
      permissions?: Partial<Record<FeatureKey, boolean>>;
      unitIds?: number[];
    };
    const profile = profileOf(db, target);
    const permissions = body.permissions ?? {};
    for (const [key, value] of Object.entries(permissions)) {
      const catalogItem = FEATURE_CATALOG.find((f) => f.key === key);
      if (!catalogItem || typeof value !== 'boolean') {
        res.status(400).json({ error: `Permissão inválida: ${key}.` });
        return;
      }
      if (catalogItem.mechanicOnly && value && profile?.slug !== 'tecnico') {
        res.status(400).json({
          error: 'Executar serviço, checklist e parecer técnico são exclusivos do mecânico (técnico).',
        });
        return;
      }
    }
    if (target.id === req.auth!.user.id && permissions.gerenciar_usuarios === false) {
      res.status(400).json({ error: 'A conta principal não pode remover o próprio acesso de gerenciar usuários.' });
      return;
    }
    let unitIds: number[] | undefined;
    if (body.unitIds !== undefined) {
      if (!Array.isArray(body.unitIds)) {
        res.status(400).json({ error: 'unitIds deve ser uma lista de unidades.' });
        return;
      }
      unitIds = [...new Set(body.unitIds.map(Number))];
      const valid = unitIds.every((id) =>
        db.companyUnits.some((u) => u.id === id && !u.deletedAt && u.companyId === company.id));
      if (!valid) {
        res.status(400).json({ error: 'Unidade não encontrada nesta empresa.' });
        return;
      }
    }
    const before = { featurePermissions: { ...(target.featurePermissions ?? {}) }, unitIds: target.unitIds ?? [] };
    target.featurePermissions = { ...(target.featurePermissions ?? {}), ...permissions };
    if (unitIds !== undefined) target.unitIds = unitIds;
    auditAs(req, 'users', target.id, 'update',
      `Permissões individuais de ${target.name} atualizadas por ${req.auth!.user.name}`,
      before, { featurePermissions: target.featurePermissions, unitIds: target.unitIds ?? [] });
    saveDb();
    res.json({
      user: sanitizeUser(target, profile),
      features: profile ? effectiveFeatures(target, profile) : {},
      adjustedKeys: Object.keys(target.featurePermissions ?? {}),
      unitIds: target.unitIds ?? [],
    });
  });

  router.post('/admin/users/:id/feature-permissions/reset', (req: AuthedRequest, res) => {
    const ctx = featurePermissionTarget(req, res);
    if (!ctx) return;
    const { target } = ctx;
    const profile = profileOf(ctx.db, target);
    target.featurePermissions = {};
    target.unitIds = [];
    auditAs(req, 'users', target.id, 'update',
      `Permissões de ${target.name} restauradas à base do perfil por ${req.auth!.user.name}`);
    saveDb();
    res.json({
      user: sanitizeUser(target, profile),
      features: profile ? effectiveFeatures(target, profile) : {},
      adjustedKeys: [],
      unitIds: [],
    });
  });

  // --- PIN do funcionario (admin/dono define ou remove) ---------------------
  router.put('/admin/users/:id/pin', (req: AuthedRequest, res) => {
    const ctx = featurePermissionTarget(req, res);
    if (!ctx) return;
    const { target } = ctx;
    const { pin } = req.body as { pin?: string | number | null };
    if (pin === null || pin === undefined || pin === '') {
      target.pinHash = undefined;
      target.pinFailedAttempts = 0;
      target.pinLockedUntil = null;
      auditAs(req, 'users', target.id, 'update', `PIN de ${target.name} removido por ${req.auth!.user.name}`);
      saveDb();
      res.json({ ok: true, hasPin: false });
      return;
    }
    const pinText = String(pin);
    if (!/^\d{4,6}$/.test(pinText)) {
      res.status(400).json({ error: 'O PIN deve ter de 4 a 6 dígitos numéricos.' });
      return;
    }
    target.pinHash = hashPassword(pinText);
    target.pinFailedAttempts = 0;
    target.pinLockedUntil = null;
    auditAs(req, 'users', target.id, 'update', `PIN de ${target.name} definido por ${req.auth!.user.name}`);
    saveDb();
    res.json({ ok: true, hasPin: true });
  });

  // --- Tela do operador ------------------------------------------------------
  router.get('/company/operator-screen', (req: AuthedRequest, res) => {
    const company = requireTenant(req, res);
    if (!company) return;
    res.json({
      blocks: company.operatorBlocks ?? {},
      notice: company.operatorNotice ?? '',
      weeklyGoal: company.operatorWeeklyGoal ?? 0,
      availableBlocks: OPERATOR_BLOCKS,
    });
  });

  router.put('/company/operator-screen', (req: AuthedRequest, res) => {
    const company = requireTenant(req, res);
    if (!company) return;
    if (!isCompanyAdmin(req)) {
      res.status(403).json({ error: 'Apenas o administrador da empresa ou o dono alteram a tela do operador.' });
      return;
    }
    const body = req.body as { blocks?: Record<string, boolean>; notice?: string; weeklyGoal?: number };
    if (body.blocks !== undefined) {
      const validKeys = new Set<string>(OPERATOR_BLOCKS.map((b) => b.key));
      for (const [key, value] of Object.entries(body.blocks)) {
        if (!validKeys.has(key) || typeof value !== 'boolean') {
          res.status(400).json({ error: `Bloco inválido: ${key}.` });
          return;
        }
      }
      company.operatorBlocks = { ...(company.operatorBlocks ?? {}), ...body.blocks };
    }
    if (body.notice !== undefined) company.operatorNotice = String(body.notice).slice(0, 500);
    if (body.weeklyGoal !== undefined) {
      const goal = Number(body.weeklyGoal);
      if (!Number.isFinite(goal) || goal < 0) {
        res.status(400).json({ error: 'Meta semanal inválida.' });
        return;
      }
      company.operatorWeeklyGoal = Math.trunc(goal);
    }
    auditAs(req, 'companies', company.id, 'update',
      `Tela do operador atualizada por ${req.auth!.user.name}`);
    saveDb();
    res.json({
      blocks: company.operatorBlocks ?? {},
      notice: company.operatorNotice ?? '',
      weeklyGoal: company.operatorWeeklyGoal ?? 0,
      availableBlocks: OPERATOR_BLOCKS,
    });
  });

  // --- Agenda ----------------------------------------------------------------
  router.get('/agenda', requireFeature('agenda'), (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    const { user } = req.auth!;
    const restrictedUnitIds = !isOwnerReq(req) && req.auth!.profile.slug !== 'admin'
      && Array.isArray(user.unitIds) && user.unitIds.length > 0
      ? new Set(user.unitIds)
      : null;
    const parseBound = (value: unknown, endOfDay: boolean): number | null => {
      if (!value) return null;
      const text = String(value);
      const time = new Date(text).getTime();
      if (Number.isNaN(time)) return null;
      return endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(text) ? time + 86399999 : time;
    };
    const from = parseBound(req.query.from, false) ?? Date.now() - 30 * 86400000;
    const to = parseBound(req.query.to, true) ?? Date.now() + 60 * 86400000;
    const unitFilter = req.query.unitId ? Number(req.query.unitId) : null;
    const assetFilter = req.query.assetId ? Number(req.query.assetId) : null;
    const typeFilter = req.query.type ? String(req.query.type) : null;

    const assets = getActiveAssets(db, company.id).filter((a) =>
      (!restrictedUnitIds || (a.unitId != null && restrictedUnitIds.has(a.unitId)))
      && (unitFilter == null || a.unitId === unitFilter)
      && (assetFilter == null || a.id === assetFilter));
    const assetById = new Map(assets.map((a) => [a.id, a]));
    const inRange = (iso: string) => {
      const t = new Date(iso).getTime();
      return !Number.isNaN(t) && t >= from && t <= to;
    };

    type AgendaEvent = Record<string, unknown> & { scheduledAt: string };
    const events: AgendaEvent[] = [];
    const orders = getActiveOrders(db, company.id).filter((w) => w.status !== 'cancelada');
    for (const wo of orders) {
      const asset = assetById.get(wo.assetId);
      if (!asset) continue;
      const scheduledAt = wo.scheduledAt || wo.dueDate;
      if (!inRange(scheduledAt)) continue;
      if (typeFilter && typeFilter !== 'os' && typeFilter !== wo.orderType) continue;
      events.push({
        id: `os-${wo.id}`,
        kind: 'os',
        workOrderId: wo.id,
        code: wo.code,
        title: wo.description,
        date: scheduledAt.slice(0, 10),
        scheduledAt,
        assetId: wo.assetId,
        assetTag: asset.tag,
        assetName: asset.name,
        unitId: asset.unitId ?? null,
        type: wo.orderType,
        status: wo.status,
        priority: wo.priority,
        responsibleId: wo.responsibleId,
        responsibleName: responsibleNameOf(db, wo),
      });
    }
    const openPlanIds = new Set(orders
      .filter((w) => w.status !== 'concluida')
      .flatMap((w) => w.sourcePlanIds ?? []));
    for (const plan of db.preventivePlans) {
      if (plan.deletedAt || !plan.active || plan.companyId !== company.id) continue;
      if (openPlanIds.has(plan.id)) continue; // ja virou OS aberta
      const asset = assetById.get(plan.assetId);
      if (!asset) continue;
      const scheduledAt = plan.nextExecutionAt;
      if (!inRange(scheduledAt)) continue;
      if (typeFilter && typeFilter !== 'preventiva' && typeFilter !== plan.routeType) continue;
      const respUser = db.users.find((u) => u.id === plan.responsibleId && u.companyId === company.id);
      const respTech = db.technicians.find((t) => t.id === plan.responsibleId && t.companyId === company.id);
      events.push({
        id: `prev-${plan.id}`,
        kind: 'preventiva',
        planId: plan.id,
        code: plan.code,
        title: plan.title,
        date: scheduledAt.slice(0, 10),
        scheduledAt,
        assetId: plan.assetId,
        assetTag: asset.tag,
        assetName: asset.name,
        unitId: asset.unitId ?? null,
        type: plan.routeType,
        status: new Date(scheduledAt).getTime() < Date.now() ? 'atrasada' : 'programada',
        priority: 'media',
        responsibleId: plan.responsibleId,
        responsibleName: respUser?.name || respTech?.name || 'Não atribuído',
      });
    }
    events.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    res.json({
      events,
      units: db.companyUnits.filter((u) => !u.deletedAt && u.companyId === company.id
        && (!restrictedUnitIds || restrictedUnitIds.has(u.id))),
      assets,
    });
  });

  // --- Detalhe e execucao da OS (somente mecanico; dono auditado) -----------
  function tenantWorkOrder(req: AuthedRequest, res: express.Response) {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return null;
    const wo = db.workOrders.find((w) =>
      w.id === Number(req.params.id) && !w.deletedAt && w.companyId === company.id);
    if (!wo) {
      res.status(404).json({ error: 'Ordem de Serviço não encontrada.' });
      return null;
    }
    return { db, company, wo };
  }

  router.get('/work-orders/:id/detail', (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const { db, company, wo } = ctx;
    res.json({
      workOrder: enrichWorkOrder(db, wo),
      parts: getActiveParts(db, company.id).map((part) => ({
        id: part.id, code: part.code, description: part.description, unit: part.unit,
        balance: part.balance, unitCost: part.unitCost, minStock: part.minStock,
        warrantyUntil: part.warrantyUntil ?? null,
      })),
      instruments: db.instruments.filter((i) => !i.deletedAt && i.companyId === company.id),
      technicians: db.technicians.filter((t) => !t.deletedAt && t.active && t.companyId === company.id),
      features: featuresOf(db, req.auth!.user),
      failureCodes: FAILURE_CODES,
    });
  });

  router.post('/work-orders/:id/execution', (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const { db, company, wo } = ctx;
    const { user, profile } = req.auth!;
    const owner = isOwnerReq(req);
    const body = req.body as {
      action?: string; reason?: string; confirmAssume?: boolean; instrumentId?: number | null;
      safetyPermit?: { critical?: boolean; loto?: boolean; epi?: boolean; areaIsolated?: boolean };
    };
    const action = body.action;
    if (!['start', 'pause', 'resume', 'finish'].includes(action ?? '')) {
      res.status(400).json({ error: 'Ação de execução inválida.' });
      return;
    }
    if (!owner && (profile.slug !== 'tecnico' || !userHasFeature(db, user, 'executar_servico'))) {
      res.status(403).json({ error: 'Somente o mecânico (técnico) inicia, pausa e finaliza o serviço.' });
      return;
    }
    const nowIso = new Date().toISOString();

    if (action === 'start') {
      if (['concluida', 'cancelada', 'aguardando_parecer'].includes(wo.status)) {
        res.status(400).json({ error: 'Esta OS não pode ser iniciada no status atual.' });
        return;
      }
      if (wo.executionStartedAt && !wo.executionFinishedAt) {
        res.status(400).json({ error: 'Execução já iniciada. Use pausar/retomar.' });
        return;
      }
      const critical = wo.priority === 'emergencial'
        || wo.orderType === 'corretiva_emergencial'
        || body.safetyPermit?.critical === true
        || wo.safetyPermit?.critical === true;
      if (critical && !(body.safetyPermit?.loto && body.safetyPermit?.epi && body.safetyPermit?.areaIsolated)) {
        res.status(400).json({
          error: 'OS crítica/emergencial exige permissão de segurança completa (LOTO, EPI e área isolada).',
        });
        return;
      }
      const instrumentId = body.instrumentId ?? wo.instrumentId ?? null;
      if (instrumentId != null) {
        const instrument = db.instruments.find((i) =>
          i.id === Number(instrumentId) && !i.deletedAt && i.companyId === company.id);
        if (!instrument) {
          res.status(400).json({ error: 'Instrumento não encontrado nesta empresa.' });
          return;
        }
        if (!instrument.active || instrument.calibrationDueAt.slice(0, 10) < dateOnlyInSaoPaulo()) {
          res.status(400).json({
            error: `Instrumento ${instrument.code} com calibração vencida. Troque o instrumento para iniciar.`,
          });
          return;
        }
        wo.instrumentId = instrument.id;
      }
      if (!owner && wo.responsibleId != null && !isResponsibleFor(db, user, wo)) {
        if (body.confirmAssume !== true) {
          res.status(409).json({
            error: 'Esta OS está atribuída a outro responsável. Confirme para assumir o serviço.',
            needsConfirmAssume: true,
          });
          return;
        }
        const tech = technicianOfUser(db, user, company.id);
        wo.responsibleId = tech?.id ?? user.id;
      }
      wo.executionStartedAt = nowIso;
      wo.executionFinishedAt = null;
      wo.executionPauses = [];
      wo.executedByUserId = user.id;
      wo.executedByName = user.name;
      wo.status = 'em_execucao';
      if (body.safetyPermit) {
        wo.safetyPermit = {
          critical,
          loto: Boolean(body.safetyPermit.loto),
          epi: Boolean(body.safetyPermit.epi),
          areaIsolated: Boolean(body.safetyPermit.areaIsolated),
          confirmedByUserId: user.id,
          confirmedByName: user.name,
          confirmedAt: nowIso,
        };
      }
      const asset = db.assets.find((a) => a.id === wo.assetId && a.companyId === company.id);
      if (asset && asset.status === 'operando') asset.status = 'em_manutencao';
      auditAs(req, 'work_orders', wo.id, 'status', `Execução da ${wo.code} iniciada por ${user.name}`);
    } else {
      // pause/resume/finish: somente quem esta executando (ou dono auditado)
      if (!canActOnExecution(db, req, wo, 'executar_servico')) {
        res.status(403).json({ error: 'Somente o mecânico que está executando pode pausar, retomar ou finalizar.' });
        return;
      }
      if (action === 'pause') {
        if (wo.status !== 'em_execucao' || !wo.executionStartedAt || wo.executionFinishedAt) {
          res.status(400).json({ error: 'A OS não está em execução para pausar.' });
          return;
        }
        if (!body.reason?.trim()) {
          res.status(400).json({ error: 'Informe o motivo da pausa.' });
          return;
        }
        wo.executionPauses = wo.executionPauses ?? [];
        wo.executionPauses.push({
          pausedAt: nowIso, resumedAt: null, reason: body.reason.trim(),
          byUserId: user.id, byName: user.name,
        });
        wo.status = 'pausada';
        auditAs(req, 'work_orders', wo.id, 'status',
          `Execução da ${wo.code} pausada por ${user.name}: ${body.reason.trim()}`);
      } else if (action === 'resume') {
        if (wo.status !== 'pausada') {
          res.status(400).json({ error: 'A OS não está pausada para retomar.' });
          return;
        }
        const open = [...(wo.executionPauses ?? [])].reverse().find((pause) => !pause.resumedAt);
        if (open) open.resumedAt = nowIso;
        wo.status = 'em_execucao';
        auditAs(req, 'work_orders', wo.id, 'status', `Execução da ${wo.code} retomada por ${user.name}`);
      } else {
        // finish
        if (!wo.executionStartedAt || wo.executionFinishedAt
          || !['em_execucao', 'pausada'].includes(wo.status)) {
          res.status(400).json({ error: 'A OS não está em execução para finalizar.' });
          return;
        }
        const checklist = db.workOrderChecklistItems.filter((c) => c.workOrderId === wo.id);
        if (checklist.length > 0 && checklist.some((c) => !c.checked)) {
          res.status(400).json({ error: 'Marque 100% do checklist antes de finalizar o serviço.' });
          return;
        }
        const open = [...(wo.executionPauses ?? [])].reverse().find((pause) => !pause.resumedAt);
        if (open) open.resumedAt = nowIso;
        wo.executionFinishedAt = nowIso;
        wo.status = 'aguardando_parecer';
        // Apontamento do cronometro (custo de mao de obra), uma unica vez.
        const tech = technicianOfUser(db, user, company.id)
          ?? db.technicians.find((t) => t.id === wo.responsibleId && t.companyId === company.id);
        if (tech && !db.workOrderLaborLogs.some((l) => l.workOrderId === wo.id
          && l.startedAt === wo.executionStartedAt)) {
          const hours = executionHours(wo);
          db.workOrderLaborLogs.push({
            id: nextId(db.workOrderLaborLogs),
            companyId: company.id,
            workOrderId: wo.id,
            technicianId: tech.id,
            startedAt: wo.executionStartedAt,
            endedAt: nowIso,
            hours,
            calculatedCost: round2(hours * tech.hourlyCost),
          });
        }
        recalculateOrder(db, wo);
        wo.actualHours = executionHours(wo);
        auditAs(req, 'work_orders', wo.id, 'status',
          `Serviço da ${wo.code} finalizado por ${user.name} (${wo.actualHours}h líquidas); aguardando parecer`);
      }
    }
    saveDb();
    res.json({ workOrder: enrichWorkOrder(db, wo), executionHours: executionHours(wo) });
  });

  router.post('/work-orders/:id/photos', (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const { db, wo } = ctx;
    const { user } = req.auth!;
    if (['concluida', 'cancelada'].includes(wo.status)) {
      res.status(400).json({ error: 'Não é possível anexar foto em OS concluída/cancelada.' });
      return;
    }
    const allowed = isOwnerReq(req)
      || canActOnExecution(db, req, wo, 'executar_servico')
      || (req.auth!.profile.slug === 'tecnico' && wo.executedByUserId == null
        && isResponsibleFor(db, user, wo));
    if (!allowed) {
      res.status(403).json({ error: 'Somente o mecânico responsável/executando anexa fotos da OS.' });
      return;
    }
    const body = req.body as { kind?: string; dataUrl?: string };
    if (!['defeito', 'servico_pronto', 'evidencia'].includes(body.kind ?? '')) {
      res.status(400).json({ error: 'Tipo de foto inválido.' });
      return;
    }
    if (!validImageDataUrl(body.dataUrl)) {
      res.status(400).json({ error: 'Foto inválida: envie imagem (data:image) de até ~1,1 MB.' });
      return;
    }
    wo.photos = wo.photos ?? [];
    if (wo.photos.length >= 12) {
      res.status(400).json({ error: 'Limite de 12 fotos por OS atingido.' });
      return;
    }
    const photo = {
      id: crypto.randomUUID(),
      kind: body.kind as 'defeito' | 'servico_pronto' | 'evidencia',
      dataUrl: body.dataUrl,
      byUserId: user.id,
      byName: user.name,
      createdAt: new Date().toISOString(),
    };
    wo.photos.push(photo);
    auditAs(req, 'work_orders', wo.id, 'update', `Foto (${photo.kind}) anexada à ${wo.code} por ${user.name}`);
    saveDb();
    res.status(201).json({ photo, photos: wo.photos });
  });

  router.post('/work-orders/:id/report', (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const { db, company, wo } = ctx;
    const { user } = req.auth!;
    if (!canActOnExecution(db, req, wo, 'parecer_tecnico')) {
      res.status(403).json({ error: 'Somente o mecânico que executou o serviço dá o parecer técnico.' });
      return;
    }
    if (!wo.executionFinishedAt || wo.status === 'concluida') {
      res.status(400).json({ error: 'Finalize o serviço antes de dar o parecer técnico.' });
      return;
    }
    const body = req.body as {
      technicalReport?: string; failureCode?: string; fiveWhys?: string[];
      signature?: { receiverName?: string; dataUrl?: string };
      photos?: Array<{ kind?: string; dataUrl?: string }>;
      noPartsUsedConfirmed?: boolean;
      downtimeStartedAt?: string; downtimeEndedAt?: string; downtimeImpact?: string;
      downtimeHours?: number;
    };
    if (!body.technicalReport?.trim()) {
      res.status(400).json({ error: 'O parecer técnico é obrigatório.' });
      return;
    }
    if (!body.signature?.receiverName?.trim() || !validImageDataUrl(body.signature?.dataUrl)) {
      res.status(400).json({ error: 'Assinatura de quem recebeu o serviço é obrigatória (nome e imagem da assinatura).' });
      return;
    }
    if (body.failureCode && !(FAILURE_CODES as readonly string[]).includes(body.failureCode)) {
      res.status(400).json({ error: 'Código de falha inválido.' });
      return;
    }
    const netParts = db.stockMovements
      .filter((m) => m.workOrderId === wo.id)
      .reduce((sum, m) => (m.movementType === 'saida_os' ? sum + m.quantity
        : m.movementType === 'devolucao' ? sum - m.quantity : sum), 0);
    const noParts = body.noPartsUsedConfirmed === true || Boolean(wo.noPartsUsedConfirmed);
    if (netParts <= 0 && !noParts) {
      res.status(400).json({
        error: 'Registre as peças utilizadas ou confirme que nenhum material foi consumido.',
      });
      return;
    }
    if (body.photos !== undefined) {
      if (!Array.isArray(body.photos)) {
        res.status(400).json({ error: 'Fotos inválidas.' });
        return;
      }
      for (const photo of body.photos) {
        if (!['defeito', 'servico_pronto', 'evidencia'].includes(photo.kind ?? '')
          || !validImageDataUrl(photo.dataUrl)) {
          res.status(400).json({ error: 'Foto inválida: envie imagem (data:image) de até ~1,1 MB.' });
          return;
        }
      }
    }
    let downtimeHours = wo.downtimeHours;
    if (body.downtimeStartedAt || body.downtimeEndedAt) {
      const start = body.downtimeStartedAt ? new Date(body.downtimeStartedAt).getTime() : NaN;
      const end = body.downtimeEndedAt ? new Date(body.downtimeEndedAt).getTime() : NaN;
      if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
        res.status(400).json({ error: 'Período de parada inválido.' });
        return;
      }
      downtimeHours = round2((end - start) / 3600000);
      wo.downtimeStartedAt = new Date(start).toISOString();
      wo.downtimeEndedAt = new Date(end).toISOString();
    } else if (body.downtimeHours !== undefined) {
      downtimeHours = Math.max(0, Number(body.downtimeHours) || 0);
    }

    const nowIso = new Date().toISOString();
    wo.technicalReport = body.technicalReport.trim();
    wo.reportByUserId = user.id;
    wo.reportByName = user.name;
    wo.failureCode = body.failureCode || wo.failureCode;
    wo.fiveWhys = Array.isArray(body.fiveWhys)
      ? body.fiveWhys.slice(0, 5).map((w) => String(w).slice(0, 500))
      : wo.fiveWhys;
    wo.downtimeImpact = body.downtimeImpact?.slice(0, 200) || wo.downtimeImpact;
    wo.downtimeHours = downtimeHours;
    wo.noPartsUsedConfirmed = noParts;
    wo.actionTaken = wo.technicalReport;
    const lastWhy = [...(wo.fiveWhys ?? [])].reverse().find((w) => w.trim());
    wo.rootCause = lastWhy || wo.failureCode || wo.rootCause;
    wo.signature = {
      receiverName: body.signature.receiverName.trim(),
      dataUrl: body.signature.dataUrl,
      signedAt: nowIso,
      recordedByUserId: user.id,
      recordedByName: user.name,
    };
    if (body.photos?.length) {
      wo.photos = wo.photos ?? [];
      for (const photo of body.photos.slice(0, Math.max(0, 12 - wo.photos.length))) {
        wo.photos.push({
          id: crypto.randomUUID(),
          kind: photo.kind as 'defeito' | 'servico_pronto' | 'evidencia',
          dataUrl: photo.dataUrl as string,
          byUserId: user.id,
          byName: user.name,
          createdAt: nowIso,
        });
      }
    }
    wo.status = 'concluida';
    wo.completedAt = nowIso;
    recalculateOrder(db, wo);
    wo.actualHours = executionHours(wo);

    const asset = db.assets.find((a) => a.id === wo.assetId && a.companyId === company.id);
    if (asset && (asset.status === 'em_manutencao' || asset.status === 'parado')) {
      const otherBlocking = db.workOrders.some((other) =>
        !other.deletedAt && other.id !== wo.id && other.assetId === asset.id
        && other.companyId === company.id
        && ['em_execucao', 'pausada', 'aguardando_peca', 'aguardando_parecer'].includes(other.status));
      if (!otherBlocking) asset.status = 'operando';
    }
    // Preventiva vinculada: reagenda por tempo e por horimetro.
    for (const planId of wo.sourcePlanIds ?? []) {
      const plan = db.preventivePlans.find((planItem) =>
        planItem.id === planId && !planItem.deletedAt && planItem.companyId === company.id);
      if (!plan) continue;
      const completionDate = nowIso.slice(0, 10);
      plan.lastExecutionAt = completionDate;
      plan.nextExecutionAt = computeRescheduledDate(plan, completionDate);
      if (plan.hourMeterInterval && asset) {
        plan.lastHourMeter = asset.hourMeter ?? asset.operatingHours ?? null;
        plan.nextHourMeter = plan.lastHourMeter != null
          ? plan.lastHourMeter + plan.hourMeterInterval
          : null;
      }
    }
    notifyInternal(db, {
      companyId: company.id,
      type: 'os_atribuida',
      title: `OS concluída · ${wo.code}`,
      message: `${user.name} concluiu a ${wo.code} com parecer técnico e assinatura de ${wo.signature.receiverName}.`,
      targetEntityId: wo.id,
      assetId: wo.assetId,
      targetRoles: ['admin', 'gestor', 'pcm', 'supervisor'],
    });
    auditAs(req, 'work_orders', wo.id, 'status',
      `Parecer técnico da ${wo.code} registrado e OS concluída por ${user.name}`);
    emitWebhook(db, company.id, 'work_order.completed', { workOrderId: wo.id, code: wo.code, assetId: wo.assetId, completedAt: wo.completedAt, totalCost: wo.totalCost, downtimeHours: wo.downtimeHours });
    saveDb();
    res.json({ workOrder: enrichWorkOrder(db, wo) });
  });

  // --- Reagendamento (autor sempre o logado) ---------------------------------
  router.post('/work-orders/:id/reschedule', requireFeature('reagendar'), (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const { db, company, wo } = ctx;
    const { user, profile } = req.auth!;
    const body = req.body as { newDate?: string; reason?: string; responsibleId?: number | null };
    if (!body.reason?.trim()) {
      res.status(400).json({ error: 'Informe o motivo do reagendamento.' });
      return;
    }
    const newTime = body.newDate ? new Date(body.newDate).getTime() : NaN;
    if (Number.isNaN(newTime)) {
      res.status(400).json({ error: 'Informe uma nova data válida.' });
      return;
    }
    if (['em_execucao', 'pausada', 'aguardando_parecer', 'concluida', 'cancelada'].includes(wo.status)) {
      res.status(400).json({ error: 'OS em execução ou concluída não pode ser reagendada.' });
      return;
    }
    let newResponsibleId = wo.responsibleId;
    if (body.responsibleId !== undefined) {
      if (body.responsibleId === null) {
        newResponsibleId = null;
      } else {
        const exists = db.technicians.some((t) =>
          t.id === Number(body.responsibleId) && !t.deletedAt && t.companyId === company.id)
          || db.users.some((u) =>
            u.id === Number(body.responsibleId) && !u.deletedAt && u.companyId === company.id);
        if (!exists) {
          res.status(400).json({ error: 'Responsável não encontrado nesta empresa.' });
          return;
        }
        newResponsibleId = Number(body.responsibleId);
      }
    }
    const previousDate = wo.scheduledAt || wo.dueDate;
    const newDateIso = new Date(newTime).toISOString();
    wo.rescheduleHistory = wo.rescheduleHistory ?? [];
    wo.rescheduleHistory.push({
      changedAt: new Date().toISOString(),
      changedByUserId: user.id,
      changedByName: user.name,
      changedByProfile: profile.slug,
      previousDate,
      newDate: newDateIso,
      reason: body.reason.trim(),
      previousResponsibleId: wo.responsibleId,
      newResponsibleId,
      ...(isOwnerReq(req) ? { viaOwnerAccess: true } : {}),
    });
    wo.scheduledAt = newDateIso;
    wo.dueDate = newDateIso;
    wo.responsibleId = newResponsibleId;
    wo.status = 'programada';
    const respTech = db.technicians.find((t) => t.id === newResponsibleId && t.companyId === company.id);
    const respUserId = respTech?.userId
      ?? (db.users.some((u) => u.id === newResponsibleId && u.companyId === company.id)
        ? newResponsibleId
        : null);
    notifyInternal(db, {
      companyId: company.id,
      type: 'os_atribuida',
      title: `OS reagendada · ${wo.code}`,
      message: `${user.name} reagendou a ${wo.code} para ${newDateIso.slice(0, 10)}. Motivo: ${body.reason.trim()}`,
      targetEntityId: wo.id,
      assetId: wo.assetId,
      targetUserIds: respUserId ? [respUserId] : [],
      targetRoles: ['admin', 'gestor', 'pcm'],
    });
    auditAs(req, 'work_orders', wo.id, 'update',
      `${wo.code} reagendada por ${user.name} para ${newDateIso.slice(0, 10)}: ${body.reason.trim()}`);
    saveDb();
    res.json({ workOrder: enrichWorkOrder(db, wo), rescheduleHistory: wo.rescheduleHistory });
  });

  router.get('/work-orders/:id/reschedule-history', (req: AuthedRequest, res) => {
    const ctx = tenantWorkOrder(req, res);
    if (!ctx) return;
    const history = ctx.wo.rescheduleHistory ?? [];
    res.json({ history, rescheduleHistory: history });
  });

  // --- Recuperacao de acesso pelo dono ---------------------------------------
  router.post('/owner/companies/:id/recovery', requireSuperAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const company = db.companies.find((c) => c.id === Number(req.params.id) && !c.deletedAt);
    if (!company) {
      res.status(404).json({ error: 'Empresa cliente não encontrada.' });
      return;
    }
    const action = (req.body as { action?: string })?.action;
    if (!['temporary-password', 'reactivate-main', 'unlock-company', 'restore-permissions']
      .includes(action ?? '')) {
      res.status(400).json({ error: 'Ação de recuperação inválida.' });
      return;
    }
    const adminProfile = db.profiles.find((profile) => profile.slug === 'admin');
    const main = db.users
      .filter((u) => u.companyId === company.id && u.profileId === adminProfile?.id && !u.isSuperAdmin)
      .sort((a, b) => a.id - b.id)[0];
    if (!main && action !== 'unlock-company') {
      res.status(404).json({ error: 'Conta principal (administrador) não encontrada nesta empresa.' });
      return;
    }
    const owner = req.auth!.user;
    const auditRecovery = (summary: string) => appendAudit(
      owner, 'companies', company.id, 'update',
      `${summary} (via acesso do dono do sistema)`, null,
      { companyId: company.id, action }, company.id, true);

    if (action === 'temporary-password') {
      // Senha forte gerada, guardada so como hash e retornada uma unica vez.
      const temporaryPassword = `Disp-${crypto.randomBytes(6).toString('base64url')}-${crypto.randomInt(1000, 9999)}`;
      main!.passwordHash = hashPassword(temporaryPassword);
      main!.mustChangePassword = true;
      main!.temporaryPasswordExpiresAt = new Date(Date.now() + 24 * 3600000).toISOString();
      main!.deletedAt = null;
      auditRecovery(`Senha temporária de recuperação gerada para ${main!.email} (${company.name})`);
      saveDb();
      res.json({
        ok: true,
        action,
        temporaryPassword,
        expiresAt: main!.temporaryPasswordExpiresAt,
        mustChangePassword: true,
        user: sanitizeUser(main!, adminProfile),
        company: sanitizeCompanyForClient(company, db),
      });
      return;
    }
    if (action === 'reactivate-main') {
      main!.active = true;
      main!.deletedAt = null;
      auditRecovery(`Conta principal ${main!.email} reativada (${company.name})`);
    } else if (action === 'unlock-company') {
      company.status = 'ativa';
      company.active = true;
      company.paymentStatus = 'em_dia';
      // Faturas vencidas ganham 7 dias para nao re-bloquear no proximo login.
      const graceDue = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      for (const invoice of db.invoices) {
        if (invoice.companyId === company.id && !invoice.deletedAt
          && invoice.status !== 'paga' && invoice.status !== 'cancelada'
          && invoice.dueDate.slice(0, 10) < dateOnlyInSaoPaulo()) {
          invoice.dueDate = graceDue;
          invoice.status = invoice.paidAmount > 0 ? 'parcial' : 'pendente';
          invoice.notes = `${invoice.notes} Desbloqueio pelo dono: vencimento prorrogado para ${graceDue}.`.trim();
        }
      }
      auditRecovery(`Empresa ${company.name} desbloqueada pelo dono`);
    } else {
      main!.featurePermissions = {};
      main!.unitIds = [];
      auditRecovery(`Permissões da conta principal ${main!.email} restauradas à base (${company.name})`);
    }
    saveDb();
    res.json({
      ok: true,
      action,
      user: main ? sanitizeUser(main, adminProfile) : null,
      company: sanitizeCompanyForClient(company, db),
    });
  });

  // --- Cadastros isolados: unidades, instrumentos, contratos, chamados ------
  function catalogWriteGuard(req: AuthedRequest, res: express.Response): Company | null {
    const company = requireTenant(req, res);
    if (!company) return null;
    if (!canWriteCatalog(req)) {
      res.status(403).json({ error: 'Sem permissão para alterar este cadastro.' });
      return null;
    }
    return company;
  }

  router.get('/company/units', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    res.json({ units: db.companyUnits.filter((u) => !u.deletedAt && u.companyId === company.id) });
  });
  router.post('/company/units', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const body = req.body as { code?: string; name?: string; city?: string };
    if (!body.code?.trim() || !body.name?.trim()) {
      res.status(400).json({ error: 'Código e nome da unidade são obrigatórios.' });
      return;
    }
    const code = body.code.trim().toUpperCase();
    if (db.companyUnits.some((u) => !u.deletedAt && u.companyId === company.id && u.code === code)) {
      res.status(400).json({ error: `Já existe unidade com o código ${code}.` });
      return;
    }
    const unit = {
      id: nextId(db.companyUnits), companyId: company.id, code,
      name: body.name.trim(), city: body.city?.trim() || '', active: true, deletedAt: null,
    };
    db.companyUnits.push(unit);
    auditAs(req, 'company_units', unit.id, 'create', `Unidade ${code} criada por ${req.auth!.user.name}`);
    saveDb();
    res.status(201).json({ unit });
  });
  router.put('/company/units/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const unit = db.companyUnits.find((u) =>
      u.id === Number(req.params.id) && !u.deletedAt && u.companyId === company.id);
    if (!unit) { res.status(404).json({ error: 'Unidade não encontrada.' }); return; }
    const body = req.body as { code?: string; name?: string; city?: string; active?: boolean };
    if (body.code !== undefined) unit.code = body.code.trim().toUpperCase();
    if (body.name !== undefined) unit.name = body.name.trim();
    if (body.city !== undefined) unit.city = body.city.trim();
    if (body.active !== undefined) unit.active = Boolean(body.active);
    auditAs(req, 'company_units', unit.id, 'update', `Unidade ${unit.code} atualizada por ${req.auth!.user.name}`);
    saveDb();
    res.json({ unit });
  });
  router.delete('/company/units/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const unit = db.companyUnits.find((u) =>
      u.id === Number(req.params.id) && !u.deletedAt && u.companyId === company.id);
    if (!unit) { res.status(404).json({ error: 'Unidade não encontrada.' }); return; }
    unit.deletedAt = new Date().toISOString();
    unit.active = false;
    auditAs(req, 'company_units', unit.id, 'delete', `Unidade ${unit.code} excluída por ${req.auth!.user.name}`);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/instruments', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    res.json({ instruments: db.instruments.filter((i) => !i.deletedAt && i.companyId === company.id) });
  });
  router.post('/instruments', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const body = req.body as {
      code?: string; name?: string; calibrationDueAt?: string; lastCalibrationAt?: string;
    };
    if (!body.code?.trim() || !body.name?.trim() || !body.calibrationDueAt) {
      res.status(400).json({ error: 'Código, nome e vencimento da calibração são obrigatórios.' });
      return;
    }
    const code = body.code.trim().toUpperCase();
    if (db.instruments.some((i) => !i.deletedAt && i.companyId === company.id && i.code === code)) {
      res.status(400).json({ error: `Já existe instrumento com o código ${code}.` });
      return;
    }
    const instrument = {
      id: nextId(db.instruments), companyId: company.id, code, name: body.name.trim(),
      calibrationDueAt: body.calibrationDueAt.slice(0, 10),
      lastCalibrationAt: body.lastCalibrationAt?.slice(0, 10) ?? null,
      active: true, deletedAt: null,
    };
    db.instruments.push(instrument);
    auditAs(req, 'instruments', instrument.id, 'create',
      `Instrumento ${code} criado por ${req.auth!.user.name}`);
    saveDb();
    res.status(201).json({ instrument });
  });
  router.put('/instruments/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const instrument = db.instruments.find((i) =>
      i.id === Number(req.params.id) && !i.deletedAt && i.companyId === company.id);
    if (!instrument) { res.status(404).json({ error: 'Instrumento não encontrado.' }); return; }
    const body = req.body as {
      code?: string; name?: string; calibrationDueAt?: string;
      lastCalibrationAt?: string | null; active?: boolean;
    };
    if (body.code !== undefined) instrument.code = body.code.trim().toUpperCase();
    if (body.name !== undefined) instrument.name = body.name.trim();
    if (body.calibrationDueAt !== undefined) instrument.calibrationDueAt = body.calibrationDueAt.slice(0, 10);
    if (body.lastCalibrationAt !== undefined) {
      instrument.lastCalibrationAt = body.lastCalibrationAt?.slice(0, 10) ?? null;
    }
    if (body.active !== undefined) instrument.active = Boolean(body.active);
    auditAs(req, 'instruments', instrument.id, 'update',
      `Instrumento ${instrument.code} atualizado por ${req.auth!.user.name}`);
    saveDb();
    res.json({ instrument });
  });
  router.delete('/instruments/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const instrument = db.instruments.find((i) =>
      i.id === Number(req.params.id) && !i.deletedAt && i.companyId === company.id);
    if (!instrument) { res.status(404).json({ error: 'Instrumento não encontrado.' }); return; }
    instrument.deletedAt = new Date().toISOString();
    instrument.active = false;
    auditAs(req, 'instruments', instrument.id, 'delete',
      `Instrumento ${instrument.code} excluído por ${req.auth!.user.name}`);
    saveDb();
    res.json({ ok: true });
  });

  router.get('/service-contracts', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    res.json({
      contracts: db.serviceContracts.filter((c) => !c.deletedAt && c.companyId === company.id),
      calls: db.externalCalls.filter((c) => !c.deletedAt && c.companyId === company.id),
    });
  });
  router.post('/service-contracts', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const body = req.body as {
      supplierId?: number | null; supplierName?: string; title?: string;
      slaHours?: number; startsAt?: string; endsAt?: string;
    };
    const supplier = body.supplierId
      ? db.suppliers.find((supplierItem) =>
        supplierItem.id === Number(body.supplierId) && !supplierItem.deletedAt
        && supplierItem.companyId === company.id)
      : undefined;
    if (body.supplierId && !supplier) {
      res.status(400).json({ error: 'Fornecedor não encontrado nesta empresa.' });
      return;
    }
    const supplierName = supplier?.name || body.supplierName?.trim() || '';
    if (!supplierName || !body.title?.trim() || !(Number(body.slaHours) > 0)) {
      res.status(400).json({ error: 'Fornecedor, título e SLA (horas) são obrigatórios.' });
      return;
    }
    const contract = {
      id: nextId(db.serviceContracts), companyId: company.id,
      supplierId: supplier?.id ?? null, supplierName, title: body.title.trim(),
      slaHours: Number(body.slaHours),
      startsAt: body.startsAt?.slice(0, 10) || dateOnlyInSaoPaulo(),
      endsAt: body.endsAt?.slice(0, 10) || dateOnlyInSaoPaulo(),
      active: true, deletedAt: null,
    };
    db.serviceContracts.push(contract);
    auditAs(req, 'service_contracts', contract.id, 'create',
      `Contrato "${contract.title}" criado por ${req.auth!.user.name}`);
    saveDb();
    res.status(201).json({ contract });
  });
  router.put('/service-contracts/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const contract = db.serviceContracts.find((c) =>
      c.id === Number(req.params.id) && !c.deletedAt && c.companyId === company.id);
    if (!contract) { res.status(404).json({ error: 'Contrato não encontrado.' }); return; }
    const body = req.body as {
      supplierName?: string; title?: string; slaHours?: number;
      startsAt?: string; endsAt?: string; active?: boolean;
    };
    if (body.supplierName !== undefined) contract.supplierName = body.supplierName.trim();
    if (body.title !== undefined) contract.title = body.title.trim();
    if (body.slaHours !== undefined && Number(body.slaHours) > 0) contract.slaHours = Number(body.slaHours);
    if (body.startsAt !== undefined) contract.startsAt = body.startsAt.slice(0, 10);
    if (body.endsAt !== undefined) contract.endsAt = body.endsAt.slice(0, 10);
    if (body.active !== undefined) contract.active = Boolean(body.active);
    auditAs(req, 'service_contracts', contract.id, 'update',
      `Contrato "${contract.title}" atualizado por ${req.auth!.user.name}`);
    saveDb();
    res.json({ contract });
  });
  router.delete('/service-contracts/:id', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const contract = db.serviceContracts.find((c) =>
      c.id === Number(req.params.id) && !c.deletedAt && c.companyId === company.id);
    if (!contract) { res.status(404).json({ error: 'Contrato não encontrado.' }); return; }
    contract.deletedAt = new Date().toISOString();
    contract.active = false;
    auditAs(req, 'service_contracts', contract.id, 'delete',
      `Contrato "${contract.title}" excluído por ${req.auth!.user.name}`);
    saveDb();
    res.json({ ok: true });
  });
  router.post('/service-contracts/:id/calls', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const contract = db.serviceContracts.find((c) =>
      c.id === Number(req.params.id) && !c.deletedAt && c.companyId === company.id);
    if (!contract) { res.status(404).json({ error: 'Contrato não encontrado.' }); return; }
    const { title } = req.body as { title?: string };
    if (!title?.trim()) {
      res.status(400).json({ error: 'Informe o título do chamado externo.' });
      return;
    }
    const openedAt = new Date();
    const id = nextId(db.externalCalls);
    const call = {
      id, companyId: company.id, contractId: contract.id,
      code: `CH-${String(id).padStart(4, '0')}`,
      title: title.trim(),
      status: 'aberto' as const,
      openedAt: openedAt.toISOString(),
      dueAt: new Date(openedAt.getTime() + contract.slaHours * 3600000).toISOString(),
      completedAt: null,
      createdByUserId: req.auth!.user.id,
      createdByName: req.auth!.user.name,
      deletedAt: null,
    };
    db.externalCalls.push(call);
    auditAs(req, 'external_calls', id, 'create',
      `Chamado externo ${call.code} aberto por ${req.auth!.user.name} (SLA ${contract.slaHours}h)`);
    saveDb();
    res.status(201).json({ call });
  });
  router.get('/external-calls', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    res.json({ calls: db.externalCalls.filter((c) => !c.deletedAt && c.companyId === company.id) });
  });
  router.patch('/external-calls/:id/status', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = catalogWriteGuard(req, res);
    if (!company) return;
    const call = db.externalCalls.find((c) =>
      c.id === Number(req.params.id) && !c.deletedAt && c.companyId === company.id);
    if (!call) { res.status(404).json({ error: 'Chamado externo não encontrado.' }); return; }
    const { status } = req.body as { status?: string };
    if (!['aberto', 'em_atendimento', 'concluido', 'cancelado'].includes(status ?? '')) {
      res.status(400).json({ error: 'Status de chamado inválido.' });
      return;
    }
    call.status = status as typeof call.status;
    call.completedAt = status === 'concluido' ? new Date().toISOString() : null;
    auditAs(req, 'external_calls', call.id, 'status',
      `Chamado externo ${call.code} -> ${status} por ${req.auth!.user.name}`);
    saveDb();
    res.json({ call });
  });

  // --- Horimetro e sensor simulado -------------------------------------------
  function tenantAsset(req: AuthedRequest, res: express.Response) {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return null;
    const asset = db.assets.find((a) =>
      a.id === Number(req.params.id) && !a.deletedAt && a.companyId === company.id);
    if (!asset) {
      res.status(404).json({ error: 'Equipamento não encontrado.' });
      return null;
    }
    const { user } = req.auth!;
    if (!isOwnerReq(req)
      && !userHasFeature(db, user, 'equipamentos')
      && !userHasFeature(db, user, 'executar_servico')) {
      res.status(403).json({ error: 'Sem permissão para registrar leitura deste equipamento.' });
      return null;
    }
    return { db, company, asset };
  }

  router.patch('/assets/:id/hour-meter', (req: AuthedRequest, res) => {
    const ctx = tenantAsset(req, res);
    if (!ctx) return;
    const { db, company, asset } = ctx;
    const hourMeter = Number((req.body as { hourMeter?: number })?.hourMeter);
    if (!Number.isFinite(hourMeter) || hourMeter < 0) {
      res.status(400).json({ error: 'Leitura de horímetro inválida.' });
      return;
    }
    const current = asset.hourMeter ?? asset.operatingHours ?? 0;
    if (hourMeter < current && !isCompanyAdmin(req)) {
      res.status(400).json({ error: 'Horímetro não pode retroceder. Peça a correção ao administrador.' });
      return;
    }
    asset.hourMeter = hourMeter;
    asset.operatingHours = hourMeter;
    const overduePreventives = db.preventivePlans.filter((plan) =>
      !plan.deletedAt && plan.active && plan.companyId === company.id && plan.assetId === asset.id
      && plan.nextHourMeter != null && hourMeter >= plan.nextHourMeter);
    auditAs(req, 'assets', asset.id, 'update',
      `Horímetro de ${asset.tag} atualizado para ${hourMeter}h por ${req.auth!.user.name}`);
    saveDb();
    res.json({ asset, overduePreventives, duePreventives: overduePreventives });
  });

  router.post('/assets/:id/sensor-simulation', (req: AuthedRequest, res) => {
    const ctx = tenantAsset(req, res);
    if (!ctx) return;
    const { db, company, asset } = ctx;
    const body = req.body as { vibrationMmS?: number; temperatureC?: number };
    const vibrationMmS = Number(body.vibrationMmS);
    const temperatureC = Number(body.temperatureC);
    if (!Number.isFinite(vibrationMmS) || vibrationMmS < 0 || vibrationMmS > 100
      || !Number.isFinite(temperatureC) || temperatureC < -50 || temperatureC > 300) {
      res.status(400).json({ error: 'Leituras de vibração/temperatura inválidas.' });
      return;
    }
    asset.sensorSimulation = {
      vibrationMmS, temperatureC, updatedAt: new Date().toISOString(), simulated: true,
    };
    let workOrder: WorkOrder | null = null;
    if (vibrationMmS >= 7.1 || temperatureC >= 90) {
      const recent = db.workOrders.find((w) =>
        !w.deletedAt && w.companyId === company.id && w.assetId === asset.id
        && w.status !== 'concluida' && w.status !== 'cancelada'
        && w.description.includes('Sensor simulado')
        && Date.now() - new Date(w.openedAt).getTime() < 3600000);
      if (recent) {
        workOrder = recent;
      } else {
        const id = nextId(db.workOrders);
        const nowIso = new Date().toISOString();
        workOrder = {
          id, companyId: company.id, code: `OS-${String(id).padStart(4, '0')}`,
          assetId: asset.id, requestId: null, requesterId: req.auth!.user.id,
          responsibleId: null, specialtyId: null,
          orderType: 'corretiva_emergencial',
          priority: vibrationMmS >= 11 || temperatureC >= 110 ? 'emergencial' : 'alta',
          status: 'aberta',
          description: `Sensor simulado acima do limite em ${asset.tag}: vibração ${vibrationMmS} mm/s, temperatura ${temperatureC} °C (leitura simulada, confirmar em campo)`,
          teamName: 'Equipe Manutenção',
          dueDate: new Date(Date.now() + 86400000).toISOString(),
          scheduledAt: nowIso,
          estimatedHours: 2, actualHours: 0, downtimeHours: 0,
          symptom: `Vibração ${vibrationMmS} mm/s / ${temperatureC} °C (simulado)`,
          failureMode: '', rootCause: '', actionTaken: '',
          laborCost: 0, partsCost: 0, thirdPartyCost: 0, totalCost: 0,
          openedAt: nowIso, completedAt: null, deletedAt: null,
        };
        db.workOrders.push(workOrder);
        const baseCheckId = nextId(db.workOrderChecklistItems);
        db.workOrderChecklistItems.push(
          { id: baseCheckId, companyId: company.id, workOrderId: id, label: 'Bloqueio e etiquetagem LOTO executados', checked: false, evidencePhotoUrl: '', sortOrder: 1 },
          { id: baseCheckId + 1, companyId: company.id, workOrderId: id, label: 'Confirmar leitura em campo e inspecionar causa', checked: false, evidencePhotoUrl: '', sortOrder: 2 },
          { id: baseCheckId + 2, companyId: company.id, workOrderId: id, label: 'Teste funcional e liberação operacional', checked: false, evidencePhotoUrl: '', sortOrder: 3 },
        );
        notifyInternal(db, {
          companyId: company.id, type: 'os_emergencial', severity: 'critical',
          title: `Sensor simulado acima do limite · ${asset.tag}`,
          message: `Vibração ${vibrationMmS} mm/s e temperatura ${temperatureC} °C (simulado). OS ${workOrder.code} criada.`,
          targetEntityId: id, assetId: asset.id,
          targetRoles: ['admin', 'gestor', 'pcm', 'supervisor', 'tecnico'],
        });
      }
    }
    auditAs(req, 'assets', asset.id, 'update',
      `Sensor simulado de ${asset.tag}: ${vibrationMmS} mm/s, ${temperatureC} °C por ${req.auth!.user.name}`);
    saveDb();
    res.json({ asset, sensorSimulation: asset.sensorSimulation, workOrder });
  });

  // --- Relatorios, TV, auditoria, exportacao, importacao previa, integracoes
  router.get('/reports/summary', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    const { user } = req.auth!;
    if (!isOwnerReq(req)
      && !userHasFeature(db, user, 'relatorios')
      && !userHasFeature(db, user, 'indicadores')) {
      res.status(403).json({ error: 'Sem permissão para relatórios/indicadores.' });
      return;
    }
    const from = req.query.from ? String(req.query.from).slice(0, 10) : '0000-01-01';
    const to = req.query.to ? String(req.query.to).slice(0, 10) : '9999-12-31';
    const orders = getActiveOrders(db, company.id).filter((w) => w.status !== 'cancelada');
    const inPeriod = orders.filter((w) => {
      const ref = (w.completedAt || w.openedAt).slice(0, 10);
      return ref >= from && ref <= to;
    });
    const completed = inPeriod.filter((w) => w.status === 'concluida');
    const open = orders.filter((w) => w.status !== 'concluida');
    const now = Date.now();
    const overdue = open.filter((w) => new Date(w.scheduledAt || w.dueDate).getTime() < now);
    const onTime = completed.filter((w) =>
      w.completedAt && new Date(w.completedAt).getTime() <= new Date(w.dueDate).getTime());
    const rescheduled = inPeriod.filter((w) => (w.rescheduleHistory ?? []).length > 0);

    const costMap = new Map<number, { assetId: number; tag: string; name: string; totalCost: number; ordersCount: number }>();
    for (const wo of inPeriod) {
      const asset = db.assets.find((a) => a.id === wo.assetId && a.companyId === company.id);
      const entry = costMap.get(wo.assetId) ?? {
        assetId: wo.assetId, tag: asset?.tag || '—', name: asset?.name || '—',
        totalCost: 0, ordersCount: 0,
      };
      entry.totalCost = round2(entry.totalCost + Number(wo.totalCost || 0));
      entry.ordersCount += 1;
      costMap.set(wo.assetId, entry);
    }
    const failureMap = new Map<string, number>();
    for (const wo of inPeriod) {
      const code = wo.failureCode || wo.failureMode || 'sem_codigo';
      failureMap.set(code, (failureMap.get(code) ?? 0) + 1);
    }
    const assets = getActiveAssets(db, company.id).filter((a) => a.hierarchyLevel === 'maquina');
    const operatingHours = assets.reduce((sum, a) => sum + Number(a.operatingHours || 0), 0);
    const reliability = calculateReliabilityMetrics(
      inPeriod,
      db.preventivePlans.filter((plan) => !plan.deletedAt && plan.companyId === company.id),
      Math.max(400, operatingHours * 0.08),
      nowInSaoPaulo(),
    );
    const downtimeHours = round2(inPeriod.reduce((sum, w) => sum + Number(w.downtimeHours || 0), 0));
    res.json({
      from, to,
      completed: completed.length,
      open: open.length,
      overdue: overdue.length,
      adherence: {
        onTime: onTime.length,
        rescheduled: rescheduled.length,
        overdue: overdue.length,
        completedTotal: completed.length,
        onTimePercent: completed.length ? round2((onTime.length / completed.length) * 100) : 100,
      },
      costByAsset: [...costMap.values()].sort((a, b) => b.totalCost - a.totalCost).slice(0, 10),
      failuresByCode: [...failureMap.entries()]
        .map(([code, count]) => ({ code, count }))
        .sort((a, b) => b.count - a.count),
      downtimeHours,
      stops: inPeriod.filter((w) => Number(w.downtimeHours || 0) > 0).length,
      mtbf: reliability.mtbf,
      mttr: reliability.mttr,
      availabilityPercent: reliability.availabilityPercent,
      reliability,
    });
  });

  router.get('/tv', requireFeature('painel_tv'), (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    const today = dateOnlyInSaoPaulo();
    const orders = getActiveOrders(db, company.id)
      .filter((w) => w.status !== 'cancelada' && w.status !== 'concluida');
    const summarize = (wo: WorkOrder) => {
      const asset = db.assets.find((a) => a.id === wo.assetId && a.companyId === company.id);
      return {
        id: wo.id, code: wo.code, title: wo.description,
        assetTag: asset?.tag || '—', assetName: asset?.name || '—',
        status: wo.status, priority: wo.priority, type: wo.orderType,
        scheduledAt: wo.scheduledAt || wo.dueDate,
        responsibleName: responsibleNameOf(db, wo),
      };
    };
    const todayOrders = orders.filter((w) =>
      dateOnlyInSaoPaulo(new Date(w.scheduledAt || w.dueDate)) === today);
    const overdueOrders = orders.filter((w) =>
      new Date(w.scheduledAt || w.dueDate).getTime() < Date.now()
      && dateOnlyInSaoPaulo(new Date(w.scheduledAt || w.dueDate)) < today);
    res.json({
      today: todayOrders.map(summarize),
      overdue: overdueOrders.map(summarize),
      stoppedAssets: getActiveAssets(db, company.id)
        .filter((a) => a.status === 'parado' || a.status === 'em_manutencao')
        .map((a) => ({
          id: a.id, tag: a.tag, name: a.name, status: a.status, criticality: a.criticality,
        })),
      updatedAt: new Date().toISOString(),
    });
  });

  router.get('/admin/audit', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    if (!isCompanyAdmin(req)
      || (!isOwnerReq(req) && !userHasFeature(db, req.auth!.user, 'auditoria'))) {
      res.status(403).json({ error: 'Auditoria restrita ao administrador da empresa ou ao dono.' });
      return;
    }
    res.json({
      auditLogs: db.auditLogs.filter((log) => log.companyId === company.id).slice(0, 200),
    });
  });

  router.get('/exports/:file', requireFeature('importar_exportar'), (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    const entity = String(req.params.file).replace(/\.csv$/i, '');
    let csv: string;
    if (entity === 'assets') {
      csv = toCsv(
        ['tag', 'nome', 'fabricante', 'modelo', 'localizacao', 'criticidade', 'status', 'horimetro'],
        getActiveAssets(db, company.id).map((a) => [
          a.tag, a.name, a.manufacturer, a.model, a.location, a.criticality, a.status,
          a.hourMeter ?? a.operatingHours,
        ]),
      );
    } else if (entity === 'work-orders') {
      csv = toCsv(
        ['codigo', 'equipamento', 'descricao', 'tipo', 'prioridade', 'status', 'responsavel', 'abertura', 'conclusao', 'custo_total'],
        getActiveOrders(db, company.id).map((w) => [
          w.code,
          db.assets.find((a) => a.id === w.assetId && a.companyId === company.id)?.tag || '',
          w.description, w.orderType, w.priority, w.status, responsibleNameOf(db, w),
          w.openedAt, w.completedAt || '', w.totalCost,
        ]),
      );
    } else if (entity === 'parts') {
      csv = toCsv(
        ['codigo', 'descricao', 'unidade', 'saldo', 'estoque_minimo', 'custo_unitario', 'localizacao'],
        getActiveParts(db, company.id).map((part) => [
          part.code, part.description, part.unit, part.balance, part.minStock,
          part.unitCost, part.physicalLocation,
        ]),
      );
    } else {
      res.status(404).json({ error: 'Exportação não encontrada. Use assets, work-orders ou parts.' });
      return;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${entity}.csv"`);
    res.send(csv);
  });

  router.post('/admin/import/preview', requireFeature('importar_exportar'), (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res);
    if (!company) return;
    const { entity, csvContent } = req.body as { entity?: string; csvContent?: string };
    if (!['assets', 'parts'].includes(entity ?? '') || !csvContent?.trim()) {
      res.status(400).json({ error: 'Informe entity (assets|parts) e o conteúdo CSV.' });
      return;
    }
    const lines = csvContent.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) {
      res.status(400).json({ error: 'O CSV precisa conter cabeçalho e ao menos uma linha de dados.' });
      return;
    }
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
    const rows: Array<{ line: number; data: Record<string, string>; errors: string[] }> = [];
    const seen = new Set<string>();
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const data: Record<string, string> = {};
      headers.forEach((header, idx) => { data[header] = cols[idx] ?? ''; });
      const errors: string[] = [];
      const key = (cols[0] || '').toUpperCase();
      if (!cols[0] || !cols[1]) errors.push('Código/TAG e nome/descrição são obrigatórios.');
      if (key && seen.has(key)) errors.push(`Código/TAG ${key} repetido no arquivo.`);
      if (key) seen.add(key);
      if (entity === 'assets' && key && db.assets.some((a) =>
        !a.deletedAt && a.companyId === company.id && a.tag.toUpperCase() === key)) {
        errors.push(`TAG ${key} já cadastrada.`);
      }
      if (entity === 'parts' && key && db.parts.some((part) =>
        !part.deletedAt && part.companyId === company.id && part.code.toUpperCase() === key)) {
        errors.push(`Código ${key} já cadastrado.`);
      }
      rows.push({ line: i + 1, data, errors });
    }
    const errorRows = rows.filter((row) => row.errors.length > 0);
    res.json({
      entity,
      headers,
      rows: rows.slice(0, 200),
      totalRows: rows.length,
      validRows: rows.length - errorRows.length,
      errorRows: errorRows.length,
      errors: errorRows.flatMap((row) => row.errors.map((error) => `Linha ${row.line}: ${error}`)),
    });
  });

  const canManageIntegrations = (req: AuthedRequest) => isOwnerReq(req)
    || (req.auth!.profile.slug === 'admin' && userHasFeature(getDb(), req.auth!.user, 'gerenciar_usuarios'));
  const sanitizeApiKey = (k: DatabaseState['apiKeys'][number]) => ({ id:k.id, name:k.name, prefix:k.prefix, scopes:k.scopes, createdByName:k.createdByName, createdAt:k.createdAt, lastUsedAt:k.lastUsedAt ?? null, expiresAt:k.expiresAt ?? null, revokedAt:k.revokedAt ?? null });
  const sanitizeWebhook = (w: DatabaseState['webhookEndpoints'][number]) => ({ id:w.id, name:w.name, url:w.url, events:w.events, active:w.active, createdByName:w.createdByName, createdAt:w.createdAt, lastDeliveryAt:w.lastDeliveryAt ?? null, lastStatus:w.lastStatus ?? null });

  router.get('/integrations', (req: AuthedRequest, res) => {
    const db = getDb();
    const company = requireTenant(req, res); if (!company) return;
    const keys = db.apiKeys.filter((k) => !k.deletedAt && k.companyId === company.id);
    const hooks = db.webhookEndpoints.filter((w) => !w.deletedAt && w.companyId === company.id);
    res.json({
      canManage: canManageIntegrations(req),
      scopes: API_SCOPES, events: WEBHOOK_EVENTS,
      apiKeys: canManageIntegrations(req) ? keys.map(sanitizeApiKey) : [],
      webhooks: canManageIntegrations(req) ? hooks.map(sanitizeWebhook) : [],
      deliveries: canManageIntegrations(req) ? db.webhookDeliveries.filter((d) => !d.deletedAt && d.companyId === company.id).slice(-50).reverse().map((d) => ({ id:d.id, endpointId:d.endpointId, event:d.event, status:d.status, attempts:d.attempts, responseStatus:d.responseStatus, error:d.error, createdAt:d.createdAt, deliveredAt:d.deliveredAt })) : [],
      items: [
        { key:'api_publica', label:'API pública', status: keys.some((k) => !k.revokedAt) ? 'conectado' : 'nao_conectado', description:'Chaves por empresa com escopos, hash, expiração, revogação e auditoria. Documentação em /api/public/v1/openapi.json.' },
        { key:'webhooks', label:'Webhooks', status: hooks.some((w) => w.active) ? 'conectado' : 'nao_conectado', description:'Eventos assinados de OS criada/concluída, preventiva vencendo e estoque baixo.' },
        { key:'erp_externo', label:'ERP externo', status:'nao_conectado', description:'Conecte via API/webhooks; nenhum ERP específico está ligado automaticamente.' },
        { key:'sensores_iot', label:'Sensores IoT', status:'nao_conectado', description:'Sensores reais ainda não conectados; a simulação continua rotulada como simulação.' },
      ],
    });
  });
  router.post('/integrations/api-keys', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const body = req.body as { name?: string; scopes?: string[]; expiresAt?: string | null };
    const scopes = (body.scopes ?? []).filter((s): s is ApiScope => (API_SCOPES as string[]).includes(s));
    if (!body.name?.trim() || !scopes.length) { res.status(400).json({ error:'Informe nome e ao menos um escopo válido.' }); return; }
    const generated = createApiKeyValue();
    const key = { id: nextId(db.apiKeys), companyId: company.id, name: body.name.trim().slice(0,80), prefix: generated.prefix,
      keyHash: generated.keyHash, scopes, createdByUserId: req.auth!.user.id, createdByName: req.auth!.user.name,
      createdAt: new Date().toISOString(), lastUsedAt:null, expiresAt: body.expiresAt || null, revokedAt:null, deletedAt:null };
    db.apiKeys.push(key);
    auditAs(req, 'api_keys', key.id, 'create', `Chave de API ${key.name} criada por ${req.auth!.user.name}`);
    saveDb(); res.status(201).json({ apiKey: sanitizeApiKey(key), secret: generated.value, warning:'Guarde agora: a chave completa não será mostrada novamente.' });
  });
  router.delete('/integrations/api-keys/:id', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const key = db.apiKeys.find((k) => k.id === Number(req.params.id) && !k.deletedAt && k.companyId === company.id);
    if (!key) { res.status(404).json({ error:'Chave não encontrada.' }); return; }
    key.revokedAt = new Date().toISOString();
    auditAs(req, 'api_keys', key.id, 'update', `Chave de API ${key.name} revogada por ${req.auth!.user.name}`);
    saveDb(); res.json({ apiKey: sanitizeApiKey(key) });
  });
  router.post('/integrations/webhooks', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const body = req.body as { name?: string; url?: string; events?: string[] };
    const events = (body.events ?? []).filter((e): e is WebhookEvent => (WEBHOOK_EVENTS as string[]).includes(e));
    const url = body.url ? validWebhookUrl(body.url.trim()) : null;
    if (!body.name?.trim() || !url || !events.length) { res.status(400).json({ error:'Informe nome, URL válida (HTTPS em produção) e ao menos um evento.' }); return; }
    const generated = createWebhookSecret();
    const hook = { id: nextId(db.webhookEndpoints), companyId: company.id, name: body.name.trim().slice(0,80), url: url.toString(),
      secretHash: generated.secretHash, events, active:true, createdByUserId:req.auth!.user.id, createdByName:req.auth!.user.name,
      createdAt:new Date().toISOString(), lastDeliveryAt:null, lastStatus:null, deletedAt:null };
    db.webhookEndpoints.push(hook);
    auditAs(req, 'webhook_endpoints', hook.id, 'create', `Webhook ${hook.name} criado por ${req.auth!.user.name}`);
    saveDb(); res.status(201).json({ webhook: sanitizeWebhook(hook), secret: generated.value, warning:'Guarde o segredo agora; ele não será mostrado novamente.' });
  });
  router.patch('/integrations/webhooks/:id', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const hook = db.webhookEndpoints.find((w) => w.id === Number(req.params.id) && !w.deletedAt && w.companyId === company.id);
    if (!hook) { res.status(404).json({ error:'Webhook não encontrado.' }); return; }
    if (typeof req.body?.active === 'boolean') hook.active = req.body.active;
    auditAs(req, 'webhook_endpoints', hook.id, 'update', `Webhook ${hook.name} ${hook.active ? 'ativado' : 'desativado'} por ${req.auth!.user.name}`);
    saveDb(); res.json({ webhook: sanitizeWebhook(hook) });
  });
  router.delete('/integrations/webhooks/:id', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const hook = db.webhookEndpoints.find((w) => w.id === Number(req.params.id) && !w.deletedAt && w.companyId === company.id);
    if (!hook) { res.status(404).json({ error:'Webhook não encontrado.' }); return; }
    hook.deletedAt = new Date().toISOString(); hook.active = false;
    auditAs(req, 'webhook_endpoints', hook.id, 'delete', `Webhook ${hook.name} removido por ${req.auth!.user.name}`);
    saveDb(); res.json({ ok:true });
  });
  router.post('/integrations/webhooks/:id/test', async (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const hook = db.webhookEndpoints.find((w) => w.id === Number(req.params.id) && !w.deletedAt && w.companyId === company.id && w.active);
    if (!hook) { res.status(404).json({ error:'Webhook ativo não encontrado.' }); return; }
    emitWebhook(db, company.id, hook.events[0], { test:true, message:'Teste de integração Disponzo' });
    saveDb(); await flushDb();
    const delivery = [...db.webhookDeliveries].reverse().find((d) => d.endpointId === hook.id);
    if (delivery && delivery.status === 'pending') await deliverWebhook(db, delivery.id);
    res.json({ delivery });
  });
  router.post('/integrations/webhooks/check-due', (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const horizon = new Date(Date.now() + 7*86400000).toISOString().slice(0,10);
    const due = db.preventivePlans.filter((p) => !p.deletedAt && p.companyId === company.id && p.active && p.nextExecutionAt.slice(0,10) <= horizon);
    let emitted = 0;
    for (const plan of due) {
      const dedupe = `${plan.id}:${plan.nextExecutionAt.slice(0,10)}`;
      if (db.webhookDeliveries.some((d) => d.companyId === company.id && d.event === 'preventive.due' && (d.payload.data as any)?.dedupeKey === dedupe)) continue;
      emitWebhook(db, company.id, 'preventive.due', { dedupeKey:dedupe, planId:plan.id, code:plan.code, assetId:plan.assetId, nextExecutionAt:plan.nextExecutionAt });
      emitted += 1;
    }
    auditAs(req, 'webhook_endpoints', company.id, 'status', `Verificação de preventivas vencendo por ${req.auth!.user.name}: ${emitted} evento(s)`);
    saveDb(); res.json({ due: due.length, emitted });
  });
  router.post('/integrations/webhook-deliveries/:id/retry', async (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    if (!canManageIntegrations(req)) { res.status(403).json({ error:'Somente a conta principal ou o dono gerenciam integrações.' }); return; }
    const delivery = db.webhookDeliveries.find((d) => d.id === Number(req.params.id) && !d.deletedAt && d.companyId === company.id);
    if (!delivery) { res.status(404).json({ error:'Entrega não encontrada.' }); return; }
    delivery.status = 'pending'; await deliverWebhook(db, delivery.id); saveDb();
    res.json({ delivery });
  });

  // Sincronização offline idempotente das ações do mecânico.
  router.post('/offline/sync', async (req: AuthedRequest, res) => {
    const db = getDb(); const company = requireTenant(req, res); if (!company) return;
    const { user } = req.auth!;
    const mutations = Array.isArray(req.body?.mutations) ? req.body.mutations.slice(0, 50) : [];
    if (!mutations.length) { res.status(400).json({ error:'Nenhuma ação offline para sincronizar.' }); return; }
    const results: Array<Record<string, unknown>> = [];
    for (const raw of mutations) {
      const m = raw as { clientMutationId?: string; action?: string; workOrderId?: number; payload?: Record<string, any>; clientCreatedAt?: string };
      const clientMutationId = String(m.clientMutationId || '').slice(0, 100);
      const action = String(m.action || '');
      const wo = db.workOrders.find((w) => w.id === Number(m.workOrderId) && !w.deletedAt && w.companyId === company.id);
      if (!clientMutationId || !wo) { results.push({ clientMutationId, status:'rejected', message:'Ação ou OS inválida.' }); continue; }
      const existing = db.offlineReceipts.find((r) => r.companyId === company.id && r.clientMutationId === clientMutationId);
      if (existing) { results.push({ clientMutationId, status: existing.status, message: existing.message, duplicate:true }); continue; }
      let status: 'applied'|'conflict'|'rejected' = 'applied'; let message = 'Sincronizado.';
      const clientTime = m.clientCreatedAt && !Number.isNaN(Date.parse(m.clientCreatedAt))
        && Date.parse(m.clientCreatedAt) <= Date.now() + 5*60000
        && Date.parse(m.clientCreatedAt) >= Date.now() - 14*86400000
        ? new Date(m.clientCreatedAt).toISOString() : new Date().toISOString();
      const payload = m.payload ?? {};
      try {
        if (action.startsWith('execution.')) {
          const act = action.split('.')[1];
          if (!isOwnerReq(req) && (req.auth!.profile.slug !== 'tecnico' || !userHasFeature(db, user, 'executar_servico'))) throw new Error('Somente o mecânico executa o serviço.');
          if (act === 'start') {
            if (wo.executionStartedAt && !wo.executionFinishedAt) { status='conflict'; message='Serviço já iniciado no servidor.'; }
            else if (['concluida','cancelada','aguardando_parecer'].includes(wo.status)) { status='conflict'; message=`OS em ${wo.status}; início offline não aplicado.`; }
            else {
              const critical = wo.priority === 'emergencial' || wo.orderType === 'corretiva_emergencial' || payload.safetyPermit?.critical === true;
              if (critical && !(payload.safetyPermit?.loto && payload.safetyPermit?.epi && payload.safetyPermit?.areaIsolated)) throw new Error('OS crítica exige LOTO, EPI e área isolada.');
              if (!isOwnerReq(req) && wo.responsibleId != null && !isResponsibleFor(db, user, wo) && payload.confirmAssume !== true) { status='conflict'; message='OS atribuída a outro responsável; confirme para assumir.'; }
              else {
                if (!isOwnerReq(req) && wo.responsibleId != null && !isResponsibleFor(db, user, wo)) wo.responsibleId = technicianOfUser(db,user,company.id)?.id ?? user.id;
                wo.executionStartedAt = clientTime; wo.executionFinishedAt = null; wo.executionPauses = [];
                wo.executedByUserId = user.id; wo.executedByName = user.name; wo.status = 'em_execucao';
                if (payload.safetyPermit) wo.safetyPermit = { critical, loto:Boolean(payload.safetyPermit.loto), epi:Boolean(payload.safetyPermit.epi), areaIsolated:Boolean(payload.safetyPermit.areaIsolated), confirmedByUserId:user.id, confirmedByName:user.name, confirmedAt:clientTime };
              }
            }
          } else {
            if (!canActOnExecution(db, req, wo, 'executar_servico')) throw new Error('Somente o mecânico que está executando pode continuar.');
            if (act === 'pause') {
              if (wo.status !== 'em_execucao') { status='conflict'; message='OS não está em execução no servidor.'; }
              else if (!String(payload.reason || '').trim()) throw new Error('Motivo da pausa obrigatório.');
              else { wo.executionPauses = wo.executionPauses ?? []; wo.executionPauses.push({ pausedAt:clientTime, resumedAt:null, reason:String(payload.reason).trim(), byUserId:user.id, byName:user.name }); wo.status='pausada'; }
            } else if (act === 'resume') {
              if (wo.status !== 'pausada') { status='conflict'; message='OS não está pausada no servidor.'; }
              else { const open=[...(wo.executionPauses??[])].reverse().find((x)=>!x.resumedAt); if(open) open.resumedAt=clientTime; wo.status='em_execucao'; }
            } else if (act === 'finish') {
              const checklist=db.workOrderChecklistItems.filter((c)=>c.workOrderId===wo.id);
              if (!wo.executionStartedAt || wo.executionFinishedAt || !['em_execucao','pausada'].includes(wo.status)) { status='conflict'; message='OS não está em execução no servidor.'; }
              else if (checklist.some((c)=>!c.checked)) { status='conflict'; message='Checklist incompleto no servidor; finalize depois de sincronizar os itens.'; }
              else { const open=[...(wo.executionPauses??[])].reverse().find((x)=>!x.resumedAt); if(open) open.resumedAt=clientTime; wo.executionFinishedAt=clientTime; wo.status='aguardando_parecer'; recalculateOrder(db,wo); wo.actualHours=executionHours(wo); }
            } else throw new Error('Ação offline inválida.');
          }
        } else if (action === 'checklist') {
          if (!canActOnExecution(db, req, wo, 'checklist')) throw new Error('Somente o mecânico executando marca o checklist.');
          const item=db.workOrderChecklistItems.find((c)=>c.id===Number(payload.itemId)&&c.workOrderId===wo.id);
          if (!item || !wo.executionStartedAt || wo.executionFinishedAt) { status='conflict'; message='Checklist não pode ser alterado no estado atual.'; }
          else item.checked = Boolean(payload.checked);
        } else if (action === 'photo') {
          if (!canActOnExecution(db, req, wo, 'executar_servico')) throw new Error('Somente o mecânico responsável anexa foto.');
          if (!['defeito','servico_pronto','evidencia'].includes(payload.kind) || !validImageDataUrl(payload.dataUrl)) throw new Error('Foto offline inválida.');
          wo.photos = wo.photos ?? [];
          if (wo.photos.length >= 12) { status='conflict'; message='Limite de fotos atingido.'; }
          else wo.photos.push({ id:clientMutationId, kind:payload.kind, dataUrl:payload.dataUrl, byUserId:user.id, byName:user.name, createdAt:clientTime });
        } else if (action === 'report') {
          if (!canActOnExecution(db, req, wo, 'parecer_tecnico')) throw new Error('Somente o mecânico que executou dá o parecer.');
          if (!wo.executionFinishedAt || wo.status === 'concluida') { status='conflict'; message='OS não está aguardando parecer no servidor.'; }
          else if (!String(payload.technicalReport || '').trim() || !payload.signature?.receiverName?.trim() || !validImageDataUrl(payload.signature?.dataUrl)) throw new Error('Parecer e assinatura obrigatórios.');
          else {
            const netParts=db.stockMovements.filter((x)=>x.workOrderId===wo.id).reduce((sum,x)=>x.movementType==='saida_os'?sum+x.quantity:x.movementType==='devolucao'?sum-x.quantity:sum,0);
            if (netParts <= 0 && payload.noPartsUsedConfirmed !== true && !wo.noPartsUsedConfirmed) throw new Error('Registre peças ou confirme nenhum material.');
            wo.technicalReport=String(payload.technicalReport).trim(); wo.actionTaken=wo.technicalReport;
            wo.reportByUserId=user.id; wo.reportByName=user.name;
            if (payload.failureCode && (FAILURE_CODES as readonly string[]).includes(payload.failureCode)) wo.failureCode=payload.failureCode;
            if (Array.isArray(payload.fiveWhys)) wo.fiveWhys=payload.fiveWhys.slice(0,5).map((x:unknown)=>String(x).slice(0,500));
            wo.noPartsUsedConfirmed = payload.noPartsUsedConfirmed === true || Boolean(wo.noPartsUsedConfirmed);
            wo.signature={ receiverName:String(payload.signature.receiverName).trim(), dataUrl:payload.signature.dataUrl, signedAt:clientTime, recordedByUserId:user.id, recordedByName:user.name };
            wo.status='concluida'; wo.completedAt=clientTime; recalculateOrder(db,wo); wo.actualHours=executionHours(wo);
            emitWebhook(db, company.id, 'work_order.completed', { workOrderId:wo.id, code:wo.code, assetId:wo.assetId, completedAt:wo.completedAt, offline:true });
          }
        } else throw new Error('Ação offline inválida.');
      } catch (error) {
        status='rejected'; message=error instanceof Error ? error.message : 'Ação recusada.';
      }
      const receipt={ id:nextId(db.offlineReceipts), companyId:company.id, clientMutationId, userId:user.id, userName:user.name,
        action, workOrderId:wo.id, status, message, clientCreatedAt:clientTime, receivedAt:new Date().toISOString(), deletedAt:null };
      db.offlineReceipts.push(receipt);
      if (status === 'applied') auditAs(req, 'work_orders', wo.id, 'status', `Ação offline ${action} da ${wo.code} sincronizada por ${user.name}`);
      results.push({ clientMutationId, status, message, workOrder: enrichWorkOrder(db, wo) });
    }
    saveDb(); res.json({ results });
  });

  return router;
}
