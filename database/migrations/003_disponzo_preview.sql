-- Disponzo migration 003: unidades, instrumentos/calibração, contratos SLA e chamados externos.
-- Demais campos da prévia (código da empresa, PIN hash, permissões individuais,
-- execução/cronômetro/pausas, fotos, assinatura, reagendamento) vivem no JSONB
-- das tabelas existentes, sempre isolados por company_id.
CREATE TABLE IF NOT EXISTS company_units (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  data JSONB NOT NULL, deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
  CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
);
CREATE INDEX IF NOT EXISTS idx_company_units_company ON company_units(company_id, deleted_at);
CREATE TABLE IF NOT EXISTS instruments (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  data JSONB NOT NULL, deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
  CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
);
CREATE INDEX IF NOT EXISTS idx_instruments_company ON instruments(company_id, deleted_at);
CREATE TABLE IF NOT EXISTS service_contracts (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  data JSONB NOT NULL, deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
  CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
);
CREATE INDEX IF NOT EXISTS idx_service_contracts_company ON service_contracts(company_id, deleted_at);
CREATE TABLE IF NOT EXISTS external_calls (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  data JSONB NOT NULL, deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
  CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
);
CREATE INDEX IF NOT EXISTS idx_external_calls_company ON external_calls(company_id, deleted_at);
INSERT INTO schema_migrations(version) VALUES (3) ON CONFLICT DO NOTHING;
