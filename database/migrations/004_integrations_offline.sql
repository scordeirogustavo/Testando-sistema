-- Disponzo 004: API keys, webhooks e recibos offline (tenant isolation)
CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT, data JSONB NOT NULL, deleted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CHECK (data ? 'id' AND (data->>'id')::INTEGER = id), CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id));
CREATE TABLE IF NOT EXISTS webhook_endpoints (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT, data JSONB NOT NULL, deleted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CHECK (data ? 'id' AND (data->>'id')::INTEGER = id), CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id));
CREATE TABLE IF NOT EXISTS webhook_deliveries (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT, data JSONB NOT NULL, deleted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CHECK (data ? 'id' AND (data->>'id')::INTEGER = id), CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id));
CREATE TABLE IF NOT EXISTS offline_receipts (id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT, data JSONB NOT NULL, deleted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), CHECK (data ? 'id' AND (data->>'id')::INTEGER = id), CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id));
CREATE INDEX IF NOT EXISTS idx_api_keys_company ON api_keys(company_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_webhook_endpoints_company ON webhook_endpoints(company_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_company ON webhook_deliveries(company_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_offline_receipts_company ON offline_receipts(company_id, deleted_at);
INSERT INTO schema_migrations(version) VALUES (4) ON CONFLICT DO NOTHING;
