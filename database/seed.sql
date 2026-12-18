-- =============================================================================
-- ManutPro ERP - Dados Iniciais (Seed) para Fábrica de Calçados
-- Nota: No runtime Node.js integrado, o banco é populado automaticamente na
-- primeira inicialização pelo módulo backend/db.ts com todos os 60 registros
-- de OS, 40 peças, 15 equipamentos, 8 técnicos e 10 planos preventivos.
-- =============================================================================

INSERT INTO profiles (slug, name, description) VALUES
  ('admin', 'Administrador', 'Acesso total ao sistema, usuários, permissões e auditoria'),
  ('gestor', 'Gestor de Manutenção', 'Dashboards, indicadores, aprovações de compras/OS e relatórios'),
  ('pcm', 'PCM / Planejador', 'Planos preventivos, programação semanal, reservas e backlog'),
  ('supervisor', 'Supervisor', 'Distribuição de equipe, acompanhamento de OS e aprovações'),
  ('tecnico', 'Técnico', 'Execução de OS, apontamento de horas, baixa de peças e checklist'),
  ('operador', 'Operador / Solicitante', 'Abertura de solicitações de serviço, etiquetas TPM e acompanhamento'),
  ('almoxarife', 'Almoxarife', 'Controle de estoque, movimentações, inventário e compras');

INSERT INTO areas (code, name, description) VALUES
  ('CORTE', 'Corte', 'Setor de corte hidráulico de couro e sintéticos'),
  ('COSTURA', 'Costura', 'Linhas de pesponto e costura industrial'),
  ('MONTAGEM', 'Montagem', 'Esteiras de montagem, conformação, solado e acabamento');

INSERT INTO specialties (code, name) VALUES
  ('MEC', 'Mecânica Industrial'),
  ('ELE', 'Elétrica Industrial'),
  ('INS', 'Instrumentação e Automação');
