-- ManutPro ERP migration 001: PostgreSQL relational persistence

CREATE TABLE IF NOT EXISTS schema_migrations (
       version INTEGER PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );

CREATE TABLE IF NOT EXISTS app_state (
       id INTEGER PRIMARY KEY CHECK (id = 1),
       platform_settings JSONB NOT NULL,
       admin_claimed BOOLEAN NOT NULL DEFAULT FALSE,
       updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );

CREATE TABLE IF NOT EXISTS subscription_plans (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      deleted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (data ? 'id' AND (data->>'id')::INTEGER = id)
    );

CREATE TABLE IF NOT EXISTS profiles (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      deleted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (data ? 'id' AND (data->>'id')::INTEGER = id)
    );

CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      deleted_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (data ? 'id' AND (data->>'id')::INTEGER = id)
    );

CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_invoices_company ON invoices(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    company_id INTEGER REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK ((company_id IS NULL AND COALESCE((data->>'companyId')::INTEGER, 0) = 0)
                OR (company_id > 0 AND (data->>'companyId')::INTEGER = company_id))
  );
  CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS password_invite_tokens (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_password_invite_tokens_company ON password_invite_tokens(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS areas (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_areas_company ON areas(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS cost_centers (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_cost_centers_company ON cost_centers(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS specialties (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_specialties_company ON specialties(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS failure_types (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_failure_types_company ON failure_types(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS failure_causes (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_failure_causes_company ON failure_causes(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS equipment_types (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_equipment_types_company ON equipment_types(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS assets (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_assets_company ON assets(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS asset_documents (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_asset_documents_company ON asset_documents(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS asset_spare_parts (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_asset_spare_parts_company ON asset_spare_parts(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS technicians (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_technicians_company ON technicians(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS technician_certifications (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_technician_certifications_company ON technician_certifications(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS on_call_schedules (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_on_call_schedules_company ON on_call_schedules(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS service_requests (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_service_requests_company ON service_requests(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS work_orders (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_work_orders_company ON work_orders(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS work_order_checklist_items (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_work_order_checklist_items_company ON work_order_checklist_items(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS work_order_labor_logs (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_work_order_labor_logs_company ON work_order_labor_logs(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS parts (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_parts_company ON parts(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_stock_movements_company ON stock_movements(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS part_reservations (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_part_reservations_company ON part_reservations(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS preventive_plans (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_preventive_plans_company ON preventive_plans(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS preventive_merge_history (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_preventive_merge_history_company ON preventive_merge_history(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS dismissed_merge_pairs (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_dismissed_merge_pairs_company ON dismissed_merge_pairs(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_suppliers_company ON suppliers(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS purchase_requests (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_purchase_requests_company ON purchase_requests(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS failure_analyses (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_failure_analyses_company ON failure_analyses(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS tpm_tags (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tpm_tags_company ON tpm_tags(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS tpm_autonomous_routines (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tpm_autonomous_routines_company ON tpm_autonomous_routines(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS tpm_opls (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK (company_id > 0 AND (data->>'companyId')::INTEGER = company_id)
  );
  CREATE INDEX IF NOT EXISTS idx_tpm_opls_company ON tpm_opls(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    company_id INTEGER REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK ((company_id IS NULL AND COALESCE((data->>'companyId')::INTEGER, 0) = 0)
                OR (company_id > 0 AND (data->>'companyId')::INTEGER = company_id))
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_company ON notifications(company_id, deleted_at);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY,
    company_id INTEGER REFERENCES companies(id) ON DELETE RESTRICT,
    data JSONB NOT NULL,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (data ? 'id' AND (data->>'id')::INTEGER = id),
    CHECK ((company_id IS NULL AND COALESCE((data->>'companyId')::INTEGER, 0) = 0)
                OR (company_id > 0 AND (data->>'companyId')::INTEGER = company_id))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_logs_company ON audit_logs(company_id, deleted_at);

INSERT INTO schema_migrations(version) VALUES (1) ON CONFLICT DO NOTHING;
