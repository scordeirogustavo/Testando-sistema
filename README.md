# Disponzo — Plataforma SaaS de Manutenção Industrial (CMMS/EAM)

Sistema web completo de gestão de manutenção industrial voltado para fábricas brasileiras, organizado em **dois ambientes totalmente separados**:

1. **Ambiente 1 — Painel do Dono do Programa (Super Administrador)**: gestão comercial, financeira e administrativa de todas as empresas clientes, planos de assinatura, faturas, bloqueio automático por inadimplência e acesso temporário auditado ao ERP de cada cliente.
2. **Ambiente 2 — ERP da Empresa Cliente**: sistema completo de manutenção industrial (ativos por tipo, solicitações, ordens de serviço, preventivas/planejadas com agrupamento inteligente, estoque, compras, equipe, confiabilidade, TPM, relatórios e central de notificações internas), isolado estritamente por `company_id`.

> **Notificações internas (sem SMTP):** o envio de e-mails de alerta foi totalmente removido. Todos os alertas operacionais (planejadas próximas, agrupamentos, atrasos, emergências, estoque mínimo, calibrações) e financeiros (faturas vencendo, inadimplência, término de teste) funcionam exclusivamente dentro do sistema.

---

## Página Inicial Comercial e Login

Quem acessa sem estar logado vê a **página inicial comercial** (`src/frontend/components/LandingPage.tsx`): apresentação do produto para fábricas, funcionalidades, como funciona, planos (sem preços fixos — proposta sob consulta), perguntas frequentes e formulário **Solicitar demonstração**. A página pública não menciona a operação interna da plataforma nem empresas de demonstração.

- O botão **Entrar** leva ao login em duas camadas: primeiro o **código da empresa** (ex.: `CALCBRASIL` na demonstração), depois usuário/e-mail e senha — ou **PIN rápido** para tablet compartilhado (demo: usuário `joao.ferreira`, PIN `4826`, só com `DEMO_MODE=true`). O dono entra pelo link discreto **Sou o dono do programa**, sem código. O código só identifica a empresa; quem autentica é o login do funcionário vinculado a ela. Primeiro acesso, ativação por convite e tela de conta bloqueada continuam funcionando; contas de acesso rápido só aparecem com `DEMO_MODE=true`.
- O formulário de demonstração monta um e-mail para o endereço configurado em `VITE_CONTACT_EMAIL` (variável de build do Vite — defina antes de `npm run build`). Sem essa configuração, ele avisa que o canal ainda não foi configurado, sem exibir contato fictício.
- Usuário já autenticado não passa pela página comercial: dono cai no Painel do Dono e cliente cai no ERP da própria empresa, como antes.

## Ambiente 1 — Painel do Dono do Programa

Ao entrar com a conta do dono (`dono@disponzo.com.br`), o usuário cai diretamente no **Painel do Dono**:

- **Dashboard do Negócio**: total de empresas clientes, ativas, em teste, suspensas e inadimplentes, receita mensal recorrente (MRR), valor a receber no mês, valor vencido em aberto, novos clientes no mês e gráfico de receita dos últimos 12 meses.
- **Empresas Clientes**: cadastro completo, edição, ativação, suspensão, cancelamento, exclusão lógica e botão **Entrar na empresa** (abre o ERP daquele cliente com faixa fixa no topo e botão **Voltar ao Painel do Dono**).
- **Planos de Assinatura**: criação e edição de planos (ex.: Básico, Profissional, Enterprise) com preço mensal, limite de usuários, limite de equipamentos e módulos liberados.
- **Pagamentos & Faturas**: controle mensal de assinaturas com geração de faturas do mês seguinte, baixa manual total ou pagamento parcial (Pix, boleto, cartão ou transferência) e cancelamento.
- **Regra automática de inadimplência**: faturas vencidas acima do limite configurável (padrão: **5 dias**) mudam automaticamente a empresa para **inadimplente** e bloqueiam o login dos usuários dela com uma tela dedicada de regularização. Ao dar baixa no pagamento, o acesso volta automaticamente.
- **Notificações do Dono**: sino exclusivo para alertas de negócio (`fatura_vencendo`, `empresa_inadimplente`, `teste_acabando`, `nova_empresa`, `assinatura_vencendo`).
- **Auditoria de Acessos**: registro de entradas, saídas e alterações realizadas pelo dono dentro de empresas clientes.

---

## Ambiente 2 — ERP da Empresa Cliente

Ao entrar com qualquer usuário de uma empresa cliente (ou quando o dono clica em **Entrar na empresa**):

- Isolamento rigoroso por `company_id` — nenhuma empresa vê dados de outra, e nenhum menu de gestão SaaS aparece para clientes.
- Módulos disponíveis conforme o plano contratado e o perfil de acesso (RBAC):
  - Dashboard executivo e indicadores (MTBF, MTTR, disponibilidade, cumprimento de preventivas)
  - Ativos / Equipamentos com cadastro por tipo, hierarquia, QR Code e importação CSV
  - Solicitações de serviço e Ordens de Serviço (corretiva, preventiva, preditiva, melhoria)
  - Planejadas & Preventivas com calendário, projeção automática e **agrupamento inteligente**
  - Estoque / Almoxarifado, Compras, Equipe Técnica, Confiabilidade (5 Porquês), TPM e Relatórios
  - **Central de Notificações interna** com sino no topo, histórico filtrável, preferências por usuário e ação direta para juntar preventivas próximas.
- **Tela de acesso bloqueado**: quando a empresa está `inadimplente`, `suspensa` ou `cancelada`, os usuários dela visualizam uma tela específica orientando a regularização financeira (o dono do sistema permanece isento).

---

## Recursos portados da prévia aprovada

- **Agenda** mês/semana/dia clicável, detalhe da OS em 3 blocos (o que será feito, parecer do mecânico, equipamento).
- **Execução só do mecânico**: iniciar/pausar/retomar/finalizar com cronômetro real (pausas descontadas), checklist completo travando a finalização, parecer + assinatura de recebimento para concluir, foto do defeito/serviço pronto, peças usadas com baixa de estoque, trava de segurança LOTO/EPI/área em serviço crítico e bloqueio por instrumento com calibração vencida. Regras aplicadas no servidor, não só na tela.
- **Permissões individuais por pessoa**: base por perfil ajustável usuário a usuário pela conta principal (sem afetar o setor), com selo de ajuste individual e volta ao padrão só daquela pessoa. Iniciar/finalizar, checklist e parecer só podem ser liberados para mecânico.
- **Dono superadministrador auditado** dentro de qualquer empresa + **recuperação de acesso** (senha temporária de exibição única com troca obrigatória, reativar conta principal, desbloquear empresa, restaurar permissões) para quando o cliente perde o acesso.
- **Tela simples do operador** × tela completa da administração, com blocos extras configuráveis pelo administrador; ajuda recolhida em ícones **?** e central de Ajuda com busca.
- **Reagendamento** com motivo obrigatório e histórico; o autor de qualquer alteração é sempre o usuário logado, nunca selecionável.
- Preventiva por horímetro, código de falha, 5 porquês, parada de máquina, custo por equipamento, aderência à programação, múltiplas unidades, garantias, contratos de terceiros com SLA, importação CSV com prévia, sensores **simulados** rotulados como simulação, relatório imprimível, painel de TV, auditoria geral e exportações CSV.

## Importar no Google AI Studio

1. No AI Studio, modo **Build**, abra o menu **+** e escolha **Import from GitHub**.
2. Autorize o acesso e selecione o repositório **Testando-sistema**.
3. Depois de alterar por lá, envie de volta ao GitHub pelo painel de sincronização; não edite nos dois lugares ao mesmo tempo.

Sem `DATABASE_URL`/`SESSION_SECRET`, o Disponzo sobe em **modo de configuração pendente**: mostra a página com aviso claro e responde `503` em toda a API, sem login, dados, segredos ou fallback JSON. Para testar o produto de verdade, conecte PostgreSQL e cadastre as variáveis no painel seguro da hospedagem/AI Studio.

## Como Cadastrar uma Nova Empresa Cliente

1. Acesse o sistema com o login do dono (`dono@disponzo.com.br`).
2. No menu lateral do Painel do Dono, clique em **Empresas Clientes** > **Nova Empresa Cliente**.
3. Preencha razão social, nome fantasia, CNPJ, localização, responsável, contato, **plano**, **valor mensal**, **dia de vencimento** e **período de teste gratuito (em dias)**.
4. Informe o nome e o e-mail do **primeiro Administrador** da empresa (opcionalmente uma senha inicial).
5. Ao salvar:
   - Se a senha inicial não for informada, o sistema exibe um **link de ativação de uso único** (hash SHA-256, válido por 72 horas) para envio direto ao cliente.
   - O administrador define sua senha e conclui o **Onboarding guiado** da fábrica.

---

## Contas de Demonstração (somente com `DEMO_MODE=true`)

Com `DEMO_MODE=false` (produção), nenhuma conta de demonstração é listada nem consegue entrar, e o primeiro acesso cria somente a conta do dono. Com `DEMO_MODE=true`, no primeiro acesso você define a senha inicial do dono (mínimo de 8 caracteres, com letras e números) e pode, opcionalmente, aplicar a mesma senha aos usuários fictícios:

- **Dono do Programa (Ambiente 1)**: `dono@disponzo.com.br`
- **Calçados Brasil** (`ativa`, 12 faturas pagas): `admin@calcadosbrasil.com.br`
- **CouroSul Componentes** (`em_teste`, vencendo em 4 dias): `admin@courosul.com.br`
- **MetalNova Estamparia** (`inadimplente`, fatura de R$ 390,00 vencida há 12 dias): `admin@metalnova.com.br`

---

## Banco de Dados (PostgreSQL)

Os dados **não** ficam mais em arquivo JSON local. O sistema exige PostgreSQL via `DATABASE_URL` (Supabase, Neon ou PostgreSQL próprio) e para com erro claro se a variável não estiver configurada.

- Migrações: `database/migrations/001_postgres_relational.sql`, `002_learning_suggestions.sql` e `003_disponzo_preview.sql` (unidades, instrumentos, contratos SLA e chamados externos) e `004_integrations_offline.sql` (chaves de API, webhooks, entregas e recibos offline). Cada coleção do domínio é uma tabela relacional; tabelas de cliente têm `company_id NOT NULL` com chave estrangeira para `companies(id)` e índice por empresa. Campos extensos do domínio ficam em `data JSONB`, com `id`, `company_id` e `deleted_at` como colunas reais e checks de consistência.
- Limitação conhecida desta etapa: as rotas ainda operam sobre o estado carregado em memória e cada mutação HTTP é gravada numa transação PostgreSQL antes da resposta. Isso garante durabilidade e isolamento por `company_id`, mas ainda não é o desenho final de consultas SQL por rota nem substitui RLS no Supabase. Antes de escalar para muitos clientes simultâneos, migrar as consultas críticas para SQL e ativar RLS como segunda trava.
- Rodar migrações manualmente: `npm run db:migrate`
- Seed de demonstração (manual, proibido em produção e substitui o estado atual): `DEMO_MODE=true npm run db:seed:demo`
- Backup: use o backup automático do provedor (ex.: Supabase Pro) **e** uma cópia externa periódica com `pg_dump "$DATABASE_URL"`. Teste a restauração antes de colocar dado real de cliente.

## Variáveis de Ambiente

Veja `.env.example`. Obrigatórias em produção:

- `DATABASE_URL`: URL do PostgreSQL. Nunca commite a URL real.
- `SESSION_SECRET`: segredo aleatório com pelo menos 32 caracteres. Sem ele, o servidor de produção não inicia.
- `DEMO_MODE=false`: em produção. `true` só para demonstração com dados fictícios; o servidor recusa `DEMO_MODE=true` com `NODE_ENV=production`.
- `NODE_ENV=production`, `PORT` e `APP_URL` conforme a hospedagem.
- `VITE_CONTACT_EMAIL` (opcional, build): e-mail comercial que recebe as solicitações de demonstração da página inicial.
- `DATABASE_CONNECTION_TIMEOUT_MS` e `DATABASE_QUERY_TIMEOUT_MS` (opcionais): timeouts do PostgreSQL; padrões 10000 e 30000.

## Rodar e Testar

```bash
bun install
cp .env.example .env   # preencher DATABASE_URL e SESSION_SECRET
npm run db:migrate
npm run build
npm start
```

Testes (inclui integração com PostgreSQL efêmero via PGlite, isolamento entre empresas, DEMO_MODE e rate limit de login):

```bash
npm run typecheck
npm test
```

## Segurança

- Login com limite de 5 tentativas falhas por e-mail e bloqueio de 15 minutos.
- Senhas iniciais exigem pelo menos 8 caracteres, com letras e números.
- Alertas são somente notificações dentro do programa; não há envio de e-mail nem dependência de SMTP.
- O dono acessa empresas clientes pelo Painel do Dono, com registro em auditoria; usuário de cliente só acessa a própria empresa.

## Aprendizado (desativado por padrão)

Três sistemas de sugestão baseados em estatística e regras explicáveis sobre o
histórico real da própria empresa — sem serviço externo pago e sem enviar dado
de cliente para fora:

1. **Risco de falha por equipamento** — score 0–100 com fatores abertos (tempo
   desde a última falha vs. MTBF, quebras recentes, preventivas atrasadas,
   criticidade, idade/uso), nível baixo/médio/alto e ação sugerida.
2. **Causa/solução na OS e na solicitação** — casos semelhantes do mesmo
   equipamento/tipo/sintoma **na mesma empresa**, causas e ações que resolveram
   ranqueadas por frequência, com links (códigos) das OS anteriores.
3. **Ajuste de intervalo preventivo** — falhas entre preventivas, execuções sem
   achado, atrasos e custo/tempo; sugere manter, encurtar ou alongar com
   justificativa e impacto estimado em execuções/horas por ano.

### Como ativar

- Nasce **desativado para todas as empresas, inclusive demo**
  (`learningEnabled=false`). Desativado, não aparece menu, tela, alerta nem
  cálculo — os endpoints respondem 404.
- Só o **Dono do Sistema** ativa, por empresa: Painel do Dono → Empresas
  Clientes → Editar → marcar "Aprendizado" (ou `PATCH /api/companies/:id/learning`
  com `{ "enabled": true }`). Usuário da empresa não consegue ativar.
- Ativado, a empresa vê o menu **Aprendizado** (risco, sugestões pendentes e
  histórico de decisões), além de painéis pontuais na OS, na solicitação e em
  Planejadas.

### Limites honestos (não vender como previsão garantida)

- É estatística descritiva do histórico, **não** é IA preditiva nem garantia de
  que a falha vai acontecer. Com pouco histórico, o sistema diz "dados
  insuficientes" em vez de inventar número (mínimos: 3 falhas por equipamento
  para risco; 4 execuções para intervalo).
- Toda sugestão mostra base, fatores, dados usados e confiança
  (baixa/média/alta conforme o tamanho da base).
- **Nada é automático:** não altera prazo, não cria OS e não muda plano
  sozinho. Aceitar/recusar é decisão humana registrada (quem, quando e
  observação); o novo intervalo só é aplicado após a aprovação de quem tem
  permissão de editar Planejadas.
- A qualidade depende do registro: OS concluída sem causa raiz/ação tomada não
  alimenta as sugestões. A arquitetura (funções puras em `backend/learning.ts`)
  permite evoluir para ML depois, sem mudar as rotas.

### Conjunto público de estudo (não é dado de cliente)

Para validar o comportamento antes de haver histórico próprio, a tela
Aprendizado mostra um conjunto público/sintético de estudo, separado de
qualquer empresa: AI4I 2020 (UCI, CC BY 4.0, DOI 10.24432/C5HS5C) alimenta e
mede risco/causa/intervalo em divisão treino/teste, e textos MaintIE/MaintNorm
(MIT) exemplificam ordens de serviço. NASA C-MAPSS não teve dado bruto
incorporado (fonte oficial indisponível na importação e sem termos claros de
redistribuição) e Microsoft Azure Predictive Maintenance não foi incorporado
(sem licença comercial/redistribuição clara). Fontes, licenças, atribuições,
importação (`npm run datasets:import`) e remoção estão em
`data/public-datasets/README.md`. Métricas e limites aparecem na própria tela;
alerta de estudo é triagem, nunca previsão garantida.


## Evolução: offline, integrações e confiabilidade

### PWA e fila offline do mecânico

- O Disponzo é instalável como PWA (`manifest.webmanifest`, ícone e service worker). O service worker guarda apenas a casca do aplicativo e arquivos estáticos; **nunca guarda respostas da API**.
- Sem conexão, iniciar/pausar/retomar/finalizar, checklist, foto e parecer do mecânico ficam numa fila IndexedDB no aparelho, com faixa visual de pendências.
- Ao reconectar, a fila sincroniza automaticamente em `POST /api/offline/sync`. Cada ação tem ID idempotente: repetir o envio não duplica. O servidor reaplica permissões e regras (só mecânico, checklist completo, parecer/assinatura, LOTO/EPI quando crítico) e devolve `applied`, `conflict` ou `rejected`; conflito não apaga trabalho feito por outra pessoa.
- Limites honestos: é preciso já ter aberto/logado e carregado a OS antes de perder a conexão; limpar dados do navegador antes de sincronizar apaga a fila; peças/estoque e demais módulos continuam online. Fotos offline ocupam espaço do aparelho e seguem o limite da OS.

### API pública e webhooks

- Tela **Integrações** (conta principal ou dono): criar/revogar chaves por empresa e criar/ativar/desativar/testar/reenviar webhooks. Chave e segredo aparecem uma única vez; no banco ficam só hashes SHA-256.
- Documentação OpenAPI sem chave: `GET /api/public/v1/openapi.json`. Endpoints com `X-API-Key` e escopos mínimos: equipamentos, OS (ler/criar), peças, preventivas e confiabilidade. Chave revogada/expirada ou sem escopo é recusada; uso é auditado e limitado à empresa da chave.
- Eventos: `work_order.created`, `work_order.completed`, `preventive.due` e `stock.low`. Entregas têm histórico, tentativa, reenvio e assinatura `X-Disponzo-Signature: sha256=HMAC_SHA256(sha256(segredo), timestamp + "." + corpo)`, com timestamp em `X-Disponzo-Timestamp`. Em produção, URL de webhook precisa ser HTTPS e não pode ser localhost.
- Importação CSV e exportações existentes foram mantidas. ERP específico e sensores reais **não** estão conectados automaticamente; a ligação é pela API/webhooks acima.

### Confiabilidade por equipamento

- Em **Indicadores**, o painel por equipamento mostra MTBF, MTTR, disponibilidade, falhas por código, custo, parada, reparo pelo cronômetro, aderência, reagendamentos e alerta de equipamento crítico recorrente, calculados dos dados reais da empresa.
- Aprendizado continua desativado por padrão e só o dono ativa por empresa; o painel de confiabilidade não é previsão de IA.

### Ainda fora desta rodada

Publicação/hospedagem, domínio/HTTPS, RLS, backup com restauração testada, LGPD/contrato/termos, cobrança recorrente, SSO corporativo, integração específica de ERP e sensores reais. Não coloque dado real de cliente antes dessas travas de publicação.
