-- ManutPro ERP migration 002: sistemas de aprendizado (desativados por padrão)
-- A flag fica em companies.data.learningEnabled (ausente/false = desativado).
-- Esta tabela guarda sugestões e decisões humanas, isoladas por empresa.
CREATE TABLE IF NOT EXISTS learning_suggestions (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  data JSONB NOT NULL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
  CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
);
CREATE INDEX IF NOT EXISTS idx_learning_suggestions_company
  ON learning_suggestions(company_id, deleted_at);
INSERT INTO schema_migrations(version) VALUES (2) ON CONFLICT DO NOTHING;
