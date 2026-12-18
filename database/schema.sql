-- =============================================================================
-- ManutPro ERP - Schema Relacional PostgreSQL (CMMS / EAM)
-- Todas as entidades utilizam exclusão lógica (deleted_at) e auditoria completa.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 0. Planos de Assinatura SaaS e Empresas Clientes (Isolamento Multi-Empresa)
CREATE TABLE subscription_plans (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(30) NOT NULL UNIQUE CHECK (slug IN ('basico', 'profissional', 'enterprise')),
  name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  monthly_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  max_users INTEGER NOT NULL DEFAULT 10,
  max_equipment INTEGER NOT NULL DEFAULT 30,
  enabled_modules JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE companies (
  id SERIAL PRIMARY KEY,
  razao_social VARCHAR(180) NOT NULL,
  name VARCHAR(160) NOT NULL,
  cnpj VARCHAR(24) NOT NULL UNIQUE,
  address VARCHAR(200) NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT '',
  state CHAR(2) NOT NULL DEFAULT 'SP',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL DEFAULT '',
  responsible_name VARCHAR(140) NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  primary_color VARCHAR(16) NOT NULL DEFAULT '#2563eb',
  status VARCHAR(20) NOT NULL DEFAULT 'em_teste' CHECK (status IN ('ativa', 'em_teste', 'inadimplente', 'suspensa', 'cancelada')),
  plan_id INTEGER REFERENCES subscription_plans(id),
  plan_name VARCHAR(80) NOT NULL DEFAULT 'Enterprise',
  monthly_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  billing_due_day INTEGER NOT NULL DEFAULT 10,
  trial_days INTEGER NOT NULL DEFAULT 0,
  trial_ends_at DATE,
  subscription_started_at DATE NOT NULL DEFAULT CURRENT_DATE,
  subscription_expires_at DATE NOT NULL,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'em_dia' CHECK (payment_status IN ('em_dia', 'pendente', 'atrasado', 'isento')),
  planned_alert_days JSONB NOT NULL DEFAULT '[7, 1, 0]'::jsonb,
  preventive_merge_window_days INTEGER NOT NULL DEFAULT 7,
  retention_days INTEGER NOT NULL DEFAULT 90,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  onboarding_step INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE platform_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  overdue_days_to_block INTEGER NOT NULL DEFAULT 5,
  trial_ending_alert_days INTEGER NOT NULL DEFAULT 5,
  invoice_due_alert_days INTEGER NOT NULL DEFAULT 5,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoices (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  plan_id INTEGER REFERENCES subscription_plans(id),
  plan_name VARCHAR(80) NOT NULL,
  reference_month CHAR(7) NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(10, 2) NOT NULL,
  paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  paid_at DATE,
  payment_method VARCHAR(20) CHECK (payment_method IN ('pix', 'boleto', 'cartao', 'transferencia')),
  status VARCHAR(20) NOT NULL DEFAULT 'pendente' CHECK (status IN ('paga', 'pendente', 'parcial', 'vencida', 'cancelada')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, reference_month)
);

-- 1. Perfis de Acesso (RBAC), Usuários e Convites de Senha
CREATE TABLE profiles (
  id SERIAL PRIMARY KEY,
  slug VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  profile_id INTEGER NOT NULL REFERENCES profiles(id),
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  department VARCHAR(80),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  notification_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE password_invite_tokens (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  email VARCHAR(160) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Cadastros Auxiliares (Áreas, Centros de Custo, Falhas, Causas, Especialidades, Tipos)
CREATE TABLE areas (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(20) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  email_recipients JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE cost_centers (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  name VARCHAR(120) NOT NULL,
  area_id INTEGER REFERENCES areas(id),
  monthly_budget NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE specialties (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  name VARCHAR(80) NOT NULL,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE failure_types (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE failure_causes (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  name VARCHAR(140) NOT NULL,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE equipment_types (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon VARCHAR(40) NOT NULL DEFAULT 'Wrench',
  color VARCHAR(20) NOT NULL DEFAULT '#2563eb',
  custom_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_plans JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- 3. Ativos / Equipamentos (Hierarquia: Planta > Área > Linha > Máquina > Componente)
CREATE TABLE assets (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  equipment_type_id INTEGER REFERENCES equipment_types(id),
  parent_id INTEGER REFERENCES assets(id),
  area_id INTEGER REFERENCES areas(id),
  cost_center_id INTEGER REFERENCES cost_centers(id),
  responsible_id INTEGER REFERENCES users(id),
  hierarchy_level VARCHAR(20) NOT NULL CHECK (hierarchy_level IN ('planta', 'area', 'linha', 'maquina', 'componente')),
  tag VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  manufacturer VARCHAR(100),
  model VARCHAR(100),
  serial_number VARCHAR(100),
  year INTEGER,
  location VARCHAR(160),
  criticality CHAR(1) NOT NULL DEFAULT 'B' CHECK (criticality IN ('A', 'B', 'C')),
  status VARCHAR(30) NOT NULL DEFAULT 'operando' CHECK (status IN ('operando', 'parado', 'em_manutencao', 'desativado')),
  operating_hours NUMERIC(12, 2) NOT NULL DEFAULT 0,
  acquisition_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
  technical_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  qr_code_payload TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, tag)
);

CREATE TABLE asset_documents (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  title VARCHAR(160) NOT NULL,
  doc_type VARCHAR(40) NOT NULL CHECK (doc_type IN ('manual', 'esquema_eletrico', 'foto', 'desenho', 'certificado')),
  file_url TEXT NOT NULL,
  uploaded_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- 4. Equipe Técnica, Certificações e Escalas
CREATE TABLE technicians (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  user_id INTEGER REFERENCES users(id),
  specialty_id INTEGER NOT NULL REFERENCES specialties(id),
  name VARCHAR(120) NOT NULL,
  registration_code VARCHAR(30) NOT NULL,
  shift VARCHAR(30) NOT NULL CHECK (shift IN ('1º Turno', '2º Turno', '3º Turno', 'Administrativo')),
  hourly_cost NUMERIC(10, 2) NOT NULL DEFAULT 0,
  skills TEXT[] NOT NULL DEFAULT '{}',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, registration_code)
);

CREATE TABLE technician_certifications (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  technician_id INTEGER NOT NULL REFERENCES technicians(id),
  name VARCHAR(120) NOT NULL,
  code VARCHAR(40) NOT NULL,
  issued_at DATE NOT NULL,
  expires_at DATE NOT NULL,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE on_call_schedules (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  technician_id INTEGER NOT NULL REFERENCES technicians(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  shift VARCHAR(40) NOT NULL,
  notes TEXT,
  deleted_at TIMESTAMPTZ
);

-- 5. Estoque / Almoxarifado
CREATE TABLE parts (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(40) NOT NULL,
  description VARCHAR(200) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  manufacturer VARCHAR(100),
  unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  physical_location VARCHAR(80) NOT NULL,
  balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  min_stock NUMERIC(12, 2) NOT NULL DEFAULT 0,
  max_stock NUMERIC(12, 2) NOT NULL DEFAULT 0,
  reorder_point NUMERIC(12, 2) NOT NULL DEFAULT 0,
  abc_class CHAR(1) NOT NULL DEFAULT 'C' CHECK (abc_class IN ('A', 'B', 'C')),
  last_movement_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE asset_spare_parts (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  part_id INTEGER NOT NULL REFERENCES parts(id),
  standard_qty NUMERIC(10, 2) NOT NULL DEFAULT 1,
  UNIQUE(asset_id, part_id)
);

-- 6. Solicitações de Serviço
CREATE TABLE service_requests (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  requester_id INTEGER NOT NULL REFERENCES users(id),
  description TEXT NOT NULL,
  photo_url TEXT,
  urgency VARCHAR(20) NOT NULL CHECK (urgency IN ('baixa', 'media', 'alta', 'critica')),
  production_impact VARCHAR(30) NOT NULL CHECK (production_impact IN ('sem_impacto', 'reducao_velocidade', 'parada_parcial', 'parada_total')),
  status VARCHAR(20) NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'em_analise', 'aprovada', 'rejeitada')),
  rejection_reason TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  work_order_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

-- 7. Ordens de Serviço (OS)
CREATE TABLE work_orders (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  request_id INTEGER REFERENCES service_requests(id),
  requester_id INTEGER REFERENCES users(id),
  responsible_id INTEGER REFERENCES technicians(id),
  specialty_id INTEGER REFERENCES specialties(id),
  source_plan_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_plan_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  planned_parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  order_type VARCHAR(30) NOT NULL CHECK (order_type IN (
    'corretiva_emergencial', 'corretiva_planejada', 'preventiva',
    'preditiva', 'inspecao', 'melhoria', 'parada_programada'
  )),
  priority VARCHAR(20) NOT NULL CHECK (priority IN ('baixa', 'media', 'alta', 'emergencial')),
  status VARCHAR(30) NOT NULL DEFAULT 'aberta' CHECK (status IN (
    'aberta', 'planejada', 'programada', 'em_execucao', 'pausada',
    'aguardando_peca', 'aguardando_terceiro', 'concluida', 'cancelada'
  )),
  description TEXT NOT NULL,
  team_name VARCHAR(80),
  due_date TIMESTAMPTZ NOT NULL,
  estimated_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  actual_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  downtime_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  symptom TEXT,
  failure_mode TEXT,
  root_cause TEXT,
  action_taken TEXT,
  no_parts_used_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  labor_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  parts_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  third_party_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

ALTER TABLE service_requests
  ADD CONSTRAINT fk_service_requests_wo
  FOREIGN KEY (work_order_id) REFERENCES work_orders(id);

CREATE TABLE work_order_checklist_items (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id),
  label TEXT NOT NULL,
  checked BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_photo_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE work_order_labor_logs (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id),
  technician_id INTEGER NOT NULL REFERENCES technicians(id),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ NOT NULL,
  hours NUMERIC(8, 2) NOT NULL,
  calculated_cost NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE stock_movements (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  part_id INTEGER NOT NULL REFERENCES parts(id),
  work_order_id INTEGER REFERENCES work_orders(id),
  user_id INTEGER REFERENCES users(id),
  movement_type VARCHAR(20) NOT NULL CHECK (movement_type IN ('entrada', 'saida_os', 'devolucao', 'ajuste')),
  quantity NUMERIC(12, 2) NOT NULL,
  unit_cost NUMERIC(12, 2) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE part_reservations (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  part_id INTEGER NOT NULL REFERENCES parts(id),
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id),
  quantity NUMERIC(12, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'reservada' CHECK (status IN ('reservada', 'atendida', 'cancelada')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Manutenção Preventiva, Planejadas e Histórico de Agrupamentos
CREATE TABLE preventive_plans (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  responsible_id INTEGER REFERENCES technicians(id),
  team_name VARCHAR(80),
  title VARCHAR(160) NOT NULL,
  route_type VARCHAR(30) NOT NULL DEFAULT 'preventiva' CHECK (route_type IN ('preventiva', 'inspecao', 'lubrificacao')),
  frequency_kind VARCHAR(20) NOT NULL DEFAULT 'mensal' CHECK (frequency_kind IN (
    'diaria', 'semanal', 'quinzenal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual', 'horas'
  )),
  frequency_type VARCHAR(10) NOT NULL CHECK (frequency_type IN ('dias', 'horas')),
  interval_value INTEGER NOT NULL,
  lead_days INTEGER NOT NULL DEFAULT 7,
  estimated_hours NUMERIC(8, 2) NOT NULL DEFAULT 1,
  first_execution_at DATE,
  last_execution_at DATE,
  next_execution_at DATE NOT NULL,
  reschedule_base VARCHAR(20) NOT NULL DEFAULT 'programada' CHECK (reschedule_base IN ('programada', 'real')),
  tasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  planned_parts JSONB NOT NULL DEFAULT '[]'::jsonb,
  email_recipients JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE preventive_merge_history (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  asset_tag VARCHAR(40) NOT NULL,
  asset_name VARCHAR(160) NOT NULL,
  plan_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  plan_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  plan_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
  original_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_date DATE NOT NULL,
  mode VARCHAR(20) NOT NULL CHECK (mode IN ('mais_cedo', 'mais_tarde', 'especifica')),
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id),
  work_order_code VARCHAR(30) NOT NULL,
  merged_by_user_id INTEGER REFERENCES users(id),
  merged_by_name VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE dismissed_merge_pairs (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  pair_key VARCHAR(160) NOT NULL,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  plan_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  dismissed_by_name VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(company_id, pair_key)
);

-- 9. Fornecedores e Compras
CREATE TABLE suppliers (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name VARCHAR(160) NOT NULL,
  cnpj VARCHAR(24) NOT NULL,
  contact_name VARCHAR(100) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(140) NOT NULL,
  avg_lead_time_days INTEGER NOT NULL DEFAULT 5,
  rating NUMERIC(3, 1) NOT NULL DEFAULT 4.5,
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, cnpj)
);

CREATE TABLE purchase_requests (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  part_id INTEGER NOT NULL REFERENCES parts(id),
  work_order_id INTEGER REFERENCES work_orders(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  requester_id INTEGER REFERENCES users(id),
  quantity NUMERIC(12, 2) NOT NULL,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'solicitacao' CHECK (status IN ('solicitacao', 'cotacao', 'aprovacao', 'pedido', 'recebimento', 'concluido')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

-- 10. Confiabilidade (5 Porquês e Planos de Ação)
CREATE TABLE failure_analyses (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  work_order_id INTEGER REFERENCES work_orders(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  responsible_id INTEGER REFERENCES users(id),
  problem_statement TEXT NOT NULL,
  whys JSONB NOT NULL DEFAULT '[]'::jsonb,
  action_plans JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'concluida')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

-- 11. TPM / Melhoria Contínua
CREATE TABLE tpm_tags (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  reporter_id INTEGER REFERENCES users(id),
  assigned_to_id INTEGER REFERENCES technicians(id),
  tag_color VARCHAR(20) NOT NULL CHECK (tag_color IN ('vermelha', 'azul', 'amarela')),
  category VARCHAR(60) NOT NULL,
  description TEXT NOT NULL,
  photo_url TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'em_tratamento', 'resolvida')),
  corrective_action TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

CREATE TABLE tpm_autonomous_routines (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  title VARCHAR(160) NOT NULL,
  frequency VARCHAR(30) NOT NULL CHECK (frequency IN ('diaria', 'semanal', 'mensal')),
  lila_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_executed_at TIMESTAMPTZ,
  executor_id INTEGER REFERENCES users(id),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE tpm_opls (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  code VARCHAR(30) NOT NULL,
  asset_id INTEGER REFERENCES assets(id),
  author_id INTEGER REFERENCES users(id),
  title VARCHAR(160) NOT NULL,
  category VARCHAR(40) NOT NULL CHECK (category IN ('conhecimento_basico', 'caso_melhoria', 'caso_problema')),
  key_point TEXT NOT NULL,
  description TEXT NOT NULL,
  safety_alert TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE(company_id, code)
);

-- 12. Central de Notificações Internas e Auditoria
CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL DEFAULT 0,
  type VARCHAR(40) NOT NULL CHECK (type IN (
    'planejada_proxima', 'preventivas_agrupaveis', 'preventiva_atrasada',
    'nova_solicitacao', 'os_atribuida', 'os_emergencial',
    'estoque_minimo', 'calibracao_vencendo', 'assinatura_vencendo',
    'fatura_vencendo', 'empresa_inadimplente', 'teste_acabando', 'nova_empresa'
  )),
  severity VARCHAR(20) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  module_link VARCHAR(40) NOT NULL,
  target_entity_id INTEGER,
  asset_id INTEGER REFERENCES assets(id),
  asset_tag VARCHAR(40),
  asset_name VARCHAR(160),
  target_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  super_admin_only BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  dedupe_key VARCHAR(160),
  merge_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id SERIAL PRIMARY KEY,
  company_id INTEGER,
  user_id INTEGER REFERENCES users(id),
  user_name VARCHAR(120) NOT NULL,
  entity VARCHAR(60) NOT NULL,
  record_id INTEGER NOT NULL,
  action VARCHAR(20) NOT NULL CHECK (action IN ('create', 'update', 'delete', 'status', 'auth', 'impersonation')),
  summary TEXT NOT NULL,
  via_owner_access BOOLEAN NOT NULL DEFAULT FALSE,
  before_data JSONB,
  after_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices para isolamento multiempresa e performance em dashboards/filtros
CREATE INDEX idx_users_company ON users(company_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_invoices_company_status ON invoices(company_id, status);
CREATE INDEX idx_assets_company ON assets(company_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_assets_type ON assets(company_id, equipment_type_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_assets_parent ON assets(parent_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_assets_area ON assets(area_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_wo_company_status ON work_orders(company_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_wo_asset ON work_orders(asset_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_wo_opened_at ON work_orders(opened_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_prev_company_next ON preventive_plans(company_id, next_execution_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_stock_movements_part ON stock_movements(part_id);
CREATE INDEX idx_audit_company_entity ON audit_logs(company_id, entity, created_at DESC);
