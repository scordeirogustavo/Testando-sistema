export const APP_TIME_ZONE = 'America/Sao_Paulo';

export function isDemoMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DEMO_MODE?.trim().toLowerCase() === 'true';
}

export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV?.trim().toLowerCase() === 'production';
}

/** Current instant. Business dates are derived in America/Sao_Paulo below. */
export function nowInSaoPaulo(): Date {
  return new Date();
}

export function dateOnlyInSaoPaulo(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function assertProductionConfig(env: NodeJS.ProcessEnv = process.env): void {
  if (!isProduction(env)) return;
  const missing: string[] = [];
  if (!env.DATABASE_URL?.trim()) missing.push('DATABASE_URL');
  if (!env.SESSION_SECRET?.trim() || env.SESSION_SECRET.trim().length < 32) {
    missing.push('SESSION_SECRET (mínimo de 32 caracteres)');
  }
  if (missing.length > 0) {
    throw new Error(`Configuração de produção incompleta: defina ${missing.join(' e ')}.`);
  }
  if (isDemoMode(env)) {
    throw new Error('DEMO_MODE=true não pode ser usado com NODE_ENV=production.');
  }
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 8) return 'A senha deve possuir pelo menos 8 caracteres.';
  if (!/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(password) || !/\d/.test(password)) {
    return 'A senha deve conter letras e números.';
  }
  return null;
}

export interface PendingConfiguration { pending: boolean; missing: string[]; demoModeForbidden: boolean }
export function pendingConfiguration(env: NodeJS.ProcessEnv = process.env): PendingConfiguration {
  const missing: string[] = [];
  if (!env.DATABASE_URL?.trim()) missing.push('DATABASE_URL');
  if (!env.SESSION_SECRET?.trim() || env.SESSION_SECRET.trim().length < 32) missing.push('SESSION_SECRET');
  const demoModeForbidden = isProduction(env) && isDemoMode(env);
  return { pending: missing.length > 0 || demoModeForbidden, missing, demoModeForbidden };
}
