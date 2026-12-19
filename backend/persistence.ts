import { Pool, type PoolClient } from 'pg';
import type { DatabaseState } from './types.ts';

/**
 * PostgreSQL persistence for the existing synchronous domain layer.
 *
 * Each domain collection is a real relational table. Tenant-owned tables have
 * company_id NOT NULL + FK to companies(id) and an index. Extensible domain
 * fields live in `data JSONB`; identity, tenancy and soft-delete are columns.
 * This is intentionally documented as a transitional architecture: queries in
 * routes still operate on the loaded state, while every HTTP mutation is
 * flushed in one PostgreSQL transaction before the JSON response is sent.
 */
export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
}
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResultLike<T>>;
  release?: () => void;
}
export interface PoolLike {
  connect(): Promise<Queryable>;
  end(): Promise<void>;
}

type CollectionKey = Exclude<keyof DatabaseState, 'platformSettings' | 'adminClaimed'>;
interface TableDef {
  key: CollectionKey;
  table: string;
  tenant: 'none' | 'required' | 'platform-or-tenant';
}

export const TABLE_DEFS: TableDef[] = [
  { key: 'subscriptionPlans', table: 'subscription_plans', tenant: 'none' },
  { key: 'profiles', table: 'profiles', tenant: 'none' },
  { key: 'companies', table: 'companies', tenant: 'none' },
  { key: 'invoices', table: 'invoices', tenant: 'required' },
  { key: 'users', table: 'users', tenant: 'platform-or-tenant' },
  { key: 'passwordInviteTokens', table: 'password_invite_tokens', tenant: 'required' },
  { key: 'areas', table: 'areas', tenant: 'required' },
  { key: 'costCenters', table: 'cost_centers', tenant: 'required' },
  { key: 'specialties', table: 'specialties', tenant: 'required' },
  { key: 'failureTypes', table: 'failure_types', tenant: 'required' },
  { key: 'failureCauses', table: 'failure_causes', tenant: 'required' },
  { key: 'equipmentTypes', table: 'equipment_types', tenant: 'required' },
  { key: 'assets', table: 'assets', tenant: 'required' },
  { key: 'assetDocuments', table: 'asset_documents', tenant: 'required' },
  { key: 'assetSpareParts', table: 'asset_spare_parts', tenant: 'required' },
  { key: 'technicians', table: 'technicians', tenant: 'required' },
  { key: 'technicianCertifications', table: 'technician_certifications', tenant: 'required' },
  { key: 'onCallSchedules', table: 'on_call_schedules', tenant: 'required' },
  { key: 'serviceRequests', table: 'service_requests', tenant: 'required' },
  { key: 'workOrders', table: 'work_orders', tenant: 'required' },
  { key: 'workOrderChecklistItems', table: 'work_order_checklist_items', tenant: 'required' },
  { key: 'workOrderLaborLogs', table: 'work_order_labor_logs', tenant: 'required' },
  { key: 'parts', table: 'parts', tenant: 'required' },
  { key: 'stockMovements', table: 'stock_movements', tenant: 'required' },
  { key: 'partReservations', table: 'part_reservations', tenant: 'required' },
  { key: 'preventivePlans', table: 'preventive_plans', tenant: 'required' },
  { key: 'preventiveMergeHistory', table: 'preventive_merge_history', tenant: 'required' },
  { key: 'dismissedMergePairs', table: 'dismissed_merge_pairs', tenant: 'required' },
  { key: 'suppliers', table: 'suppliers', tenant: 'required' },
  { key: 'purchaseRequests', table: 'purchase_requests', tenant: 'required' },
  { key: 'failureAnalyses', table: 'failure_analyses', tenant: 'required' },
  { key: 'tpmTags', table: 'tpm_tags', tenant: 'required' },
  { key: 'tpmAutonomousRoutines', table: 'tpm_autonomous_routines', tenant: 'required' },
  { key: 'tpmOpls', table: 'tpm_opls', tenant: 'required' },
  { key: 'notifications', table: 'notifications', tenant: 'platform-or-tenant' },
  { key: 'auditLogs', table: 'audit_logs', tenant: 'platform-or-tenant' },
  { key: 'learningSuggestions', table: 'learning_suggestions', tenant: 'required' },
  { key: 'companyUnits', table: 'company_units', tenant: 'required' },
  { key: 'instruments', table: 'instruments', tenant: 'required' },
  { key: 'serviceContracts', table: 'service_contracts', tenant: 'required' },
  { key: 'externalCalls', table: 'external_calls', tenant: 'required' },
  { key: 'apiKeys', table: 'api_keys', tenant: 'required' },
  { key: 'webhookEndpoints', table: 'webhook_endpoints', tenant: 'required' },
  { key: 'webhookDeliveries', table: 'webhook_deliveries', tenant: 'required' },
  { key: 'offlineReceipts', table: 'offline_receipts', tenant: 'required' },
];

function tableSql(def: TableDef): string {
  if (def.table === 'companies') {
    return `CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      deleted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (data ? 'id' AND (data->>'id')::INTEGER = id)
    );`;
  }
  if (def.tenant === 'none') {
    return `CREATE TABLE IF NOT EXISTS ${def.table} (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      deleted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (data ? 'id' AND (data->>'id')::INTEGER = id)
    );`;
  }
  const notNull = def.tenant === 'required' ? ' NOT NULL' : '';
  const companyCheck =
    def.tenant === 'required'
      ? `CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)`
      : `CHECK ((company_id IS NULL AND COALESCE((data->>'companyId')::INTEGER, 0) = 0)
                OR (company_id > 0 AND (data->>'companyId')::INTEGER = company_id))`;
  return `CREATE TABLE IF NOT EXISTS ${def.table} (
    id INTEGER PRIMARY KEY,
    company_id INTEGER${notNull} REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    ${companyCheck}
  );
  CREATE INDEX IF NOT EXISTS idx_${def.table}_company ON ${def.table}(company_id, deleted_at);`;
}

export function migrationSql(): string {
  return [
    `-- Disponzo migrations 001+002+003+004: PostgreSQL relational persistence (Disponzo)`,
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version INTEGER PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );`,
    `CREATE TABLE IF NOT EXISTS app_state (
       id INTEGER PRIMARY KEY CHECK (id = 1),
       platform_settings JSONB NOT NULL,
       admin_claimed BOOLEAN NOT NULL DEFAULT FALSE,
       updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );`,
    ...TABLE_DEFS.map(tableSql),
    `INSERT INTO schema_migrations(version) VALUES (1), (2), (3), (4) ON CONFLICT DO NOTHING;`,
  ].join('\n\n');
}

export async function runMigrations(client: Queryable): Promise<void> {
  await client.query(migrationSql());
}

type Row = { id: number; companyId?: number; deletedAt?: string | null; [key: string]: unknown };

function rowsOf(state: DatabaseState, def: TableDef): Row[] {
  return state[def.key] as unknown as Row[];
}

export function validateTenantState(state: DatabaseState): void {
  const companyIds = new Set(state.companies.map((c) => c.id));
  for (const def of TABLE_DEFS) {
    const seen = new Set<number>();
    for (const row of rowsOf(state, def)) {
      if (!Number.isInteger(row.id) || row.id <= 0) {
        throw new Error(`Registro sem id válido em ${def.key}.`);
      }
      if (seen.has(row.id)) throw new Error(`Id duplicado ${row.id} em ${def.key}.`);
      seen.add(row.id);
      if (def.tenant === 'required') {
        if (!row.companyId || row.companyId <= 0 || !companyIds.has(row.companyId)) {
          throw new Error(
            `Registro ${row.id} em ${def.key} sem companyId válido; atribuição automática a outra empresa é proibida.`,
          );
        }
      }
      if (def.tenant === 'platform-or-tenant' && row.companyId && row.companyId > 0 && !companyIds.has(row.companyId)) {
        throw new Error(`Registro ${row.id} em ${def.key} referencia empresa inexistente.`);
      }
    }
  }
}

export async function loadState(client: Queryable): Promise<DatabaseState | null> {
  const app = await client.query<{ platform_settings: unknown; admin_claimed: boolean }>(
    'SELECT platform_settings, admin_claimed FROM app_state WHERE id = 1',
  );
  if (app.rows.length === 0) return null;
  const state = {
    platformSettings: app.rows[0].platform_settings,
    adminClaimed: app.rows[0].admin_claimed,
  } as DatabaseState;
  for (const def of TABLE_DEFS) {
    const result = await client.query<{ data: unknown }>(`SELECT data FROM ${def.table} ORDER BY id`);
    (state as unknown as Record<string, unknown>)[def.key] = result.rows.map((r) => r.data);
  }
  return state;
}

export async function persistState(client: Queryable, state: DatabaseState): Promise<void> {
  validateTenantState(state);
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO app_state(id, platform_settings, admin_claimed, updated_at)
       VALUES (1, $1::jsonb, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET platform_settings = EXCLUDED.platform_settings,
         admin_claimed = EXCLUDED.admin_claimed, updated_at = NOW()`,
      [JSON.stringify(state.platformSettings), state.adminClaimed],
    );
    // Upsert parents first (plans/profiles/companies are first in TABLE_DEFS),
    // then tenant rows. Deletes run in reverse order below.
    for (const def of TABLE_DEFS) {
      for (const row of rowsOf(state, def)) {
        if (def.tenant === 'none') {
          await client.query(
            `INSERT INTO ${def.table}(id, data, deleted_at, updated_at)
             VALUES ($1, $2::jsonb, $3, NOW())
             ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data,
               deleted_at = EXCLUDED.deleted_at, updated_at = NOW()`,
            [row.id, JSON.stringify(row), row.deletedAt ?? null],
          );
        } else {
          const companyId = row.companyId && row.companyId > 0 ? row.companyId : null;
          await client.query(
            `INSERT INTO ${def.table}(id, company_id, data, deleted_at, updated_at)
             VALUES ($1, $2, $3::jsonb, $4, NOW())
             ON CONFLICT (id) DO UPDATE SET company_id = EXCLUDED.company_id,
               data = EXCLUDED.data, deleted_at = EXCLUDED.deleted_at, updated_at = NOW()`,
            [row.id, companyId, JSON.stringify(row), row.deletedAt ?? null],
          );
        }
      }
    }
    for (const def of [...TABLE_DEFS].reverse()) {
      const ids = rowsOf(state, def).map((r) => r.id);
      if (ids.length === 0) {
        await client.query(`DELETE FROM ${def.table}`);
      } else {
        await client.query(`DELETE FROM ${def.table} WHERE NOT (id = ANY($1::int[]))`, [ids]);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export function createPool(databaseUrl: string): PoolLike {
  const pool = new Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: Number(process.env.DATABASE_CONNECTION_TIMEOUT_MS || 10000), query_timeout: Number(process.env.DATABASE_QUERY_TIMEOUT_MS || 30000) });
  return {
    connect: async () => (await pool.connect()) as unknown as PoolClient & Queryable,
    end: () => pool.end(),
  };
}
