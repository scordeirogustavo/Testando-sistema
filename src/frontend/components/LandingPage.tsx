import React, { useState } from 'react';
import { DisponzoLogo } from './DisponzoLogo.tsx';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarCheck2,
  Check,
  ChevronDown,
  ClipboardList,
  Cpu,
  Factory,
  Gauge,
  Layers,
  Menu,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';

/**
 * Página inicial comercial do Disponzo.
 *
 * Linguagem voltada ao cliente final (indústrias e fábricas).
 * Não exibe informações internas da operação do produto.
 *
 * O botão "Solicitar demonstração" usa o e-mail comercial configurado em
 * VITE_CONTACT_EMAIL (variável de build). Sem essa configuração, o formulário
 * avisa honestamente que o canal ainda não foi configurado — nenhum contato
 * fictício é exibido.
 */

const CONTACT_EMAIL = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim() || '';

const NAV_LINKS = [
  { href: '#beneficios', label: 'Benefícios' },
  { href: '#funcionalidades', label: 'Funcionalidades' },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#planos', label: 'Planos' },
  { href: '#faq', label: 'Perguntas frequentes' },
];

const PAINS = [
  {
    title: 'Preventiva vencendo sem ninguém ver',
    text: 'Planilhas e quadros não avisam. A manutenção planejada atrasa, vira corretiva emergencial e para a produção na pior hora.',
  },
  {
    title: 'Histórico espalhado',
    text: 'Cada técnico guarda uma parte da história da máquina: papel, memória, mensagem. Quando a falha volta, ninguém sabe o que já foi feito.',
  },
  {
    title: 'Peça que falta na hora do reparo',
    text: 'A máquina abre, o defeito aparece e a peça não está no almoxarifado. O tempo de parada cresce esperando compra emergencial.',
  },
  {
    title: 'Decisão sem número',
    text: 'Sem MTBF, MTTR e custo por equipamento, fica difícil saber qual máquina consome o orçamento e onde investir primeiro.',
  },
];

const FEATURES = [
  {
    icon: Cpu,
    title: 'Equipamentos por tipo',
    text: 'Cadastre máquinas por tipo — compressor, prensa, esteira, motor — com ficha técnica, localização, criticidade, QR Code e histórico completo de cada ativo.',
  },
  {
    icon: CalendarCheck2,
    title: 'Planejadas organizadas por tempo',
    text: 'Preventivas diárias, semanais, mensais e por horas de operação em calendário e linha do tempo, com checklist, peças previstas e responsável.',
  },
  {
    icon: Sparkles,
    title: 'Alerta para juntar preventivas',
    text: 'Quando uma preventiva semanal e uma mensal do mesmo equipamento caem perto, o Disponzo avisa e oferece executar as duas juntas, numa única parada.',
  },
  {
    icon: Wrench,
    title: 'Ordens de serviço completas',
    text: 'Solicitação, aprovação, planejamento, execução e encerramento com causa da falha, tempo de parada, horas da equipe e custo calculado automaticamente.',
  },
  {
    icon: Boxes,
    title: 'Estoque de peças de reposição',
    text: 'Saldo, estoque mínimo, reserva para a OS e baixa direto no reparo. Alerta interno quando uma peça crítica está acabando.',
  },
  {
    icon: Gauge,
    title: 'Indicadores de confiabilidade',
    text: 'MTBF, MTTR, disponibilidade, backlog, cumprimento de preventivas e Pareto de falhas — por equipamento, área e período.',
  },
  {
    icon: Bell,
    title: 'Notificações dentro do programa',
    text: 'Planejada se aproximando, preventiva atrasada, OS emergencial e estoque baixo chegam na central de notificações da equipe, sem depender de e-mail.',
  },
  {
    icon: BarChart3,
    title: 'Relatórios para decidir',
    text: 'Custo de manutenção por máquina e por área, equipamentos que mais param e mais custam, e exportação para análise externa.',
  },
];

const STEPS = [
  {
    title: 'Cadastre sua fábrica',
    text: 'Áreas, tipos de equipamento e máquinas, com importação por planilha para começar rápido.',
  },
  {
    title: 'Monte os planos preventivos',
    text: 'Frequência, checklist e peças de cada manutenção planejada. O sistema gera as ordens automaticamente.',
  },
  {
    title: 'Execute com a equipe',
    text: 'Técnicos recebem as OS, apontam horas e peças, registram causa e ação. Operadores abrem solicitações com foto.',
  },
  {
    title: 'Acompanhe e melhore',
    text: 'Indicadores mostram onde a fábrica perde tempo e dinheiro, para atacar primeiro a maior perda.',
  },
];

const AUDIENCE = [
  'Indústrias de pequeno e médio porte que ainda controlam a manutenção em planilha ou papel',
  'Equipes de PCM que precisam organizar preventivas e reduzir corretiva emergencial',
  'Gestores que querem custo e disponibilidade por equipamento para decidir investimento',
  'Fábricas com vários setores, turnos e especialidades — mecânica, elétrica e instrumentação',
];

const PLANS = [
  {
    name: 'Básico',
    tagline: 'Para organizar a manutenção do dia a dia',
    items: [
      'Equipamentos e ordens de serviço',
      'Manutenção preventiva programada',
      'Estoque de peças',
      'Notificações internas',
    ],
    featured: false,
  },
  {
    name: 'Profissional',
    tagline: 'Para planejar, medir e reduzir paradas',
    items: [
      'Tudo do Básico',
      'Alerta para juntar preventivas próximas',
      'Indicadores MTBF, MTTR e disponibilidade',
      'Compras e equipe técnica',
      'Relatórios gerenciais',
    ],
    featured: true,
  },
  {
    name: 'Enterprise',
    tagline: 'Para operações maiores e mais complexas',
    items: [
      'Tudo do Profissional',
      'Limites ampliados de usuários e equipamentos',
      'TPM e melhoria contínua',
      'Análise estruturada de falhas',
    ],
    featured: false,
  },
];

const FAQ = [
  {
    q: 'Preciso instalar algum programa?',
    a: 'Não. O Disponzo funciona no navegador, no computador, tablet e celular. Cada usuário entra com seu e-mail e senha e enxerga apenas o que o perfil dele permite.',
  },
  {
    q: 'Serve para uma fábrica pequena?',
    a: 'Sim. O sistema foi pensado para indústrias de pequeno e médio porte: cadastro rápido de equipamentos, planos preventivos simples de montar e telas diretas para o técnico usar no chão de fábrica.',
  },
  {
    q: 'Como o alerta de juntar preventivas funciona?',
    a: 'Quando duas manutenções planejadas do mesmo equipamento caem em datas próximas — por exemplo, uma semanal e uma mensal — o sistema avisa e oferece executar as duas juntas, numa única ordem de serviço e uma única parada da máquina.',
  },
  {
    q: 'Os dados da minha empresa ficam separados dos de outras?',
    a: 'Sim. Cada empresa cliente tem seu ambiente próprio e isolado: equipamentos, ordens de serviço, estoque e usuários de uma empresa nunca aparecem para outra.',
  },
  {
    q: 'Quanto custa?',
    a: 'Os planos são dimensionados pelo tamanho da operação — número de usuários, equipamentos e módulos. Solicite uma demonstração para receber a proposta adequada à sua fábrica.',
  },
];

function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
        <DisponzoLogo size={28} />
      </span>
      <span
        className={`font-display text-xl font-bold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}
      >
        Disponzo
      </span>
    </span>
  );
}

/** Ilustração genérica de painel, feita em JSX — sem dados de clientes reais. */
function DashboardMockup() {
  return (
    <div
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xl shadow-slate-900/5 sm:p-5"
      role="img"
      aria-label="Ilustração do painel do Disponzo com indicadores de manutenção, preventivas da semana e ordens de serviço"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <span className="text-sm font-semibold text-slate-900">Painel de manutenção</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
          Planta operando
        </span>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
        {[
          { label: 'Disponibilidade', shortLabel: 'Disponib.', value: '94,2%' },
          { label: 'MTBF', shortLabel: 'MTBF', value: '186 h' },
          { label: 'MTTR', shortLabel: 'MTTR', value: '2,4 h' },
        ].map((kpi) => (
          <div key={kpi.label} className="min-w-0 rounded-xl bg-slate-50 p-2.5 sm:p-3">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 sm:text-[11px]">
              <span className="sm:hidden">{kpi.shortLabel}</span>
              <span className="hidden sm:inline">{kpi.label}</span>
            </p>
            <p className="mt-1 font-display text-lg font-bold text-slate-900 sm:text-xl">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
        <p className="flex items-start gap-2 text-sm font-semibold text-amber-900">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Preventivas próximas no Compressor 01
        </p>
        <p className="mt-1 pl-6 text-sm text-amber-800">
          A semanal e a mensal caem na mesma semana. Executar as duas juntas, numa única parada?
        </p>
        <div className="mt-3 flex gap-2 pl-6">
          <span className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white">
            Juntar e executar juntas
          </span>
          <span className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800">
            Manter separadas
          </span>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {[
          { tag: 'PREV-1042', desc: 'Preventiva mensal · Prensa hidráulica', status: 'Programada', tone: 'bg-blue-50 text-blue-700' },
          { tag: 'OS-2218', desc: 'Troca de rolamento · Esteira de montagem', status: 'Em execução', tone: 'bg-indigo-50 text-indigo-700' },
          { tag: 'PREV-1057', desc: 'Inspeção e lubrificação · Motor da extrusora', status: 'Concluída', tone: 'bg-emerald-50 text-emerald-700' },
        ].map((row) => (
          <div
            key={row.tag}
            className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold text-slate-500">{row.tag}</p>
              <p className="truncate text-sm text-slate-800">{row.desc}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${row.tone}`}>
              {row.status}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-slate-400">Dados meramente ilustrativos.</p>
    </div>
  );
}

function DemoForm() {
  const [form, setForm] = useState({ nome: '', empresa: '', email: '', telefone: '', mensagem: '' });
  const [notice, setNotice] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!CONTACT_EMAIL) {
      setNotice(
        'O canal de demonstração ainda está sendo configurado. Enquanto isso, se você já é cliente, use o botão Entrar para acessar sua conta.',
      );
      return;
    }
    const subject = encodeURIComponent(`Solicitação de demonstração — Disponzo (${form.empresa})`);
    const body = encodeURIComponent(
      [
        `Nome: ${form.nome}`,
        `Empresa: ${form.empresa}`,
        `E-mail: ${form.email}`,
        form.telefone ? `Telefone/WhatsApp: ${form.telefone}` : '',
        '',
        form.mensagem || 'Gostaria de conhecer o Disponzo em uma demonstração.',
      ]
        .filter(Boolean)
        .join('\n'),
    );
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    setNotice('Abrimos seu aplicativo de e-mail com a solicitação preenchida. É só enviar.');
  }

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20';

  return (
    <form onSubmit={handleSubmit} className="space-y-4" aria-label="Formulário de solicitação de demonstração">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="demo-nome" className="block text-sm font-semibold text-slate-800">
            Seu nome
          </label>
          <input
            id="demo-nome"
            required
            autoComplete="name"
            value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
            className={inputClass}
            placeholder="Nome completo"
          />
        </div>
        <div>
          <label htmlFor="demo-empresa" className="block text-sm font-semibold text-slate-800">
            Empresa
          </label>
          <input
            id="demo-empresa"
            required
            autoComplete="organization"
            value={form.empresa}
            onChange={(e) => setForm({ ...form, empresa: e.target.value })}
            className={inputClass}
            placeholder="Nome da fábrica/indústria"
          />
        </div>
        <div>
          <label htmlFor="demo-email" className="block text-sm font-semibold text-slate-800">
            E-mail de trabalho
          </label>
          <input
            id="demo-email"
            type="email"
            required
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className={inputClass}
            placeholder="voce@suaempresa.com.br"
          />
        </div>
        <div>
          <label htmlFor="demo-telefone" className="block text-sm font-semibold text-slate-800">
            Telefone / WhatsApp <span className="font-normal text-slate-500">(opcional)</span>
          </label>
          <input
            id="demo-telefone"
            type="tel"
            autoComplete="tel"
            value={form.telefone}
            onChange={(e) => setForm({ ...form, telefone: e.target.value })}
            className={inputClass}
            placeholder="(00) 00000-0000"
          />
        </div>
      </div>
      <div>
        <label htmlFor="demo-mensagem" className="block text-sm font-semibold text-slate-800">
          Como é a manutenção hoje? <span className="font-normal text-slate-500">(opcional)</span>
        </label>
        <textarea
          id="demo-mensagem"
          rows={3}
          value={form.mensagem}
          onChange={(e) => setForm({ ...form, mensagem: e.target.value })}
          className={inputClass}
          placeholder="Ex.: controlamos as preventivas em planilha e queremos reduzir paradas não programadas."
        />
      </div>
      {notice && (
        <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          {notice}
        </p>
      )}
      <button
        type="submit"
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 sm:w-auto"
      >
        Solicitar demonstração
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
}

export function LandingPage({ onLogin }: { onLogin: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Ir para o conteúdo
      </a>

      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a href="#inicio" aria-label="Disponzo — página inicial">
            <Logo />
          </a>
          <nav className="hidden items-center gap-7 lg:flex" aria-label="Navegação principal">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLogin}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
            >
              Entrar
            </button>
            <a
              href="#demonstracao"
              className="hidden rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 sm:inline-block"
            >
              Solicitar demonstração
            </a>
            <button
              type="button"
              className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="border-t border-slate-100 px-4 py-3 lg:hidden" aria-label="Navegação móvel">
            <ul className="space-y-1">
              {NAV_LINKS.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    onClick={() => setMenuOpen(false)}
                    className="block rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="#demonstracao"
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-md px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
                >
                  Solicitar demonstração
                </a>
              </li>
            </ul>
          </nav>
        )}
      </header>

      <main id="conteudo">
        {/* Hero */}
        <section id="inicio" className="bg-gradient-to-b from-slate-50 to-white">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:py-20">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Gestão de manutenção industrial
              </p>
              <h1 className="mt-5 font-display text-4xl font-bold leading-tight tracking-tight text-slate-900 sm:text-5xl">
                Menos máquina parada. Mais manutenção planejada.
              </h1>
              <p className="mt-5 text-lg leading-relaxed text-slate-600">
                O Disponzo organiza equipamentos, preventivas, ordens de serviço, peças e
                indicadores da sua fábrica em um só lugar — para a equipe parar de apagar incêndio
                e começar a prevenir a falha.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <a
                  href="#demonstracao"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                >
                  Solicitar demonstração
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={onLogin}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                >
                  Já sou cliente — Entrar
                </button>
              </div>
              <ul className="mt-8 space-y-2 text-sm text-slate-600">
                {[
                  'Preventivas geradas automaticamente, sem planilha de controle',
                  'Alerta inteligente para juntar manutenções próximas e parar a máquina uma vez só',
                  'MTBF, MTTR e disponibilidade calculados a partir das ordens de serviço',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <DashboardMockup />
          </div>
        </section>

        {/* Problema / benefícios */}
        <section id="beneficios" className="py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                O problema não é falta de esforço. É falta de sistema.
              </h2>
              <p className="mt-4 text-lg text-slate-600">
                A maioria das fábricas perde produção pelos mesmos motivos — e quase todos são
                evitáveis com planejamento visível e histórico organizado.
              </p>
            </div>
            <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2">
              {PAINS.map((pain) => (
                <article key={pain.title} className="rounded-2xl border border-slate-200 p-6">
                  <h3 className="font-display text-lg font-semibold text-slate-900">{pain.title}</h3>
                  <p className="mt-2 leading-relaxed text-slate-600">{pain.text}</p>
                </article>
              ))}
            </div>
            <div className="mt-10 grid grid-cols-1 gap-5 rounded-2xl bg-slate-900 p-6 text-white sm:grid-cols-3 sm:p-8">
              {[
                {
                  icon: CalendarCheck2,
                  title: 'Planejamento que se cumpre',
                  text: 'Preventivas com data, responsável e alerta antes de vencer — e registro do que foi feito.',
                },
                {
                  icon: ClipboardList,
                  title: 'Execução rastreável',
                  text: 'Cada reparo com causa, ação, horas, peças e custo. O histórico da máquina deixa de depender da memória.',
                },
                {
                  icon: Gauge,
                  title: 'Gestão com indicadores',
                  text: 'Disponibilidade, MTBF, MTTR e custo por equipamento para priorizar onde o dinheiro rende mais.',
                },
              ].map((benefit) => (
                <div key={benefit.title}>
                  <benefit.icon className="h-6 w-6 text-blue-400" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-lg font-semibold">{benefit.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{benefit.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Funcionalidades */}
        <section id="funcionalidades" className="bg-slate-50 py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                Tudo que a manutenção precisa, num sistema só
              </h2>
              <p className="mt-4 text-lg text-slate-600">
                Do cadastro do equipamento ao indicador de confiabilidade, sem retrabalho entre
                planilhas.
              </p>
            </div>
            <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((feature) => (
                <article
                  key={feature.title}
                  className="rounded-2xl border border-slate-200 bg-white p-6"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <feature.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{feature.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Como funciona */}
        <section id="como-funciona" className="py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
              Como funciona
            </h2>
            <ol className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((step, index) => (
                <li key={step.title}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 font-display text-base font-bold text-white">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 font-display text-lg font-semibold text-slate-900">
                    {step.title}
                  </h3>
                  <p className="mt-2 leading-relaxed text-slate-600">{step.text}</p>
                </li>
              ))}
            </ol>

            <div className="mt-14 grid grid-cols-1 items-start gap-8 rounded-2xl border border-slate-200 p-6 sm:p-8 lg:grid-cols-2">
              <div>
                <h3 className="flex items-center gap-2 font-display text-2xl font-bold text-slate-900">
                  <Layers className="h-6 w-6 text-blue-600" aria-hidden="true" />
                  Para quem é o Disponzo
                </h3>
                <ul className="mt-5 space-y-3">
                  {AUDIENCE.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-slate-700">
                      <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-slate-50 p-6">
                <h3 className="flex items-center gap-2 font-display text-lg font-semibold text-slate-900">
                  <ShieldCheck className="h-5 w-5 text-blue-600" aria-hidden="true" />
                  Seus dados, só da sua empresa
                </h3>
                <p className="mt-3 leading-relaxed text-slate-600">
                  Cada empresa cliente trabalha no seu próprio ambiente isolado, com usuários e
                  permissões por perfil — gestor, PCM, supervisor, técnico e operador enxergam só o
                  que precisam para o trabalho deles.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Planos */}
        <section id="planos" className="bg-slate-50 py-16 lg:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
                Planos para cada tamanho de operação
              </h2>
              <p className="mt-4 text-lg text-slate-600">
                A proposta é dimensionada pelo número de usuários, equipamentos e módulos da sua
                fábrica. Solicite uma demonstração e receba os valores para o seu caso.
              </p>
            </div>
            <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {PLANS.map((plan) => (
                <article
                  key={plan.name}
                  className={`flex flex-col rounded-2xl border bg-white p-6 ${
                    plan.featured
                      ? 'border-blue-600 shadow-lg shadow-blue-600/10'
                      : 'border-slate-200'
                  }`}
                >
                  {plan.featured && (
                    <span className="mb-3 inline-flex w-fit rounded-full bg-blue-600 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
                      Mais escolhido
                    </span>
                  )}
                  <h3 className="font-display text-xl font-bold text-slate-900">{plan.name}</h3>
                  <p className="mt-1 text-sm text-slate-600">{plan.tagline}</p>
                  <p className="mt-5 font-display text-2xl font-bold text-slate-900">
                    Sob consulta
                  </p>
                  <ul className="mt-5 flex-1 space-y-2.5">
                    {plan.items.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-sm text-slate-700">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <a
                    href="#demonstracao"
                    className={`mt-6 inline-flex items-center justify-center rounded-lg px-5 py-3 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 ${
                      plan.featured
                        ? 'bg-blue-600 text-white hover:bg-blue-700'
                        : 'border border-slate-300 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    Solicitar demonstração
                  </a>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="py-16 lg:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">
              Perguntas frequentes
            </h2>
            <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
              {FAQ.map((item, index) => {
                const open = openFaq === index;
                return (
                  <div key={item.q}>
                    <h3>
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={`faq-resposta-${index}`}
                        onClick={() => setOpenFaq(open ? null : index)}
                        className="flex w-full items-center justify-between gap-4 py-5 text-left font-display text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        {item.q}
                        <ChevronDown
                          className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    </h3>
                    {open && (
                      <div id={`faq-resposta-${index}`} className="pb-5 leading-relaxed text-slate-600">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Demonstração */}
        <section id="demonstracao" className="bg-slate-900 py-16 lg:py-20">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <div className="text-white">
              <h2 className="font-display text-3xl font-bold tracking-tight">
                Veja o Disponzo funcionando na sua realidade
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-slate-300">
                Conte como a manutenção funciona hoje na sua fábrica e mostramos, numa
                demonstração guiada, como ficariam suas preventivas, ordens de serviço e
                indicadores dentro do sistema.
              </p>
              <ul className="mt-6 space-y-3 text-slate-300">
                {[
                  'Demonstração com os tipos de equipamento da sua planta',
                  'Proposta dimensionada para o tamanho da sua operação',
                  'Sem compromisso: você decide depois de ver funcionando',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-8 text-sm text-slate-400">
                Já é cliente?{' '}
                <button
                  type="button"
                  onClick={onLogin}
                  className="font-semibold text-white underline underline-offset-4 hover:text-blue-300"
                >
                  Entrar na sua conta
                </button>
              </p>
            </div>
            <div className="rounded-2xl bg-white p-6 sm:p-8">
              <DemoForm />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-100 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center">
          <div>
            <Logo />
            <p className="mt-3 max-w-md text-sm text-slate-600">
              Gestão de manutenção industrial para fábricas que querem menos parada não programada
              e mais manutenção planejada.
            </p>
          </div>
          <nav aria-label="Links do rodapé" className="flex flex-wrap gap-x-6 gap-y-2">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-sm font-medium text-slate-600 hover:text-slate-900"
              >
                {link.label}
              </a>
            ))}
            <button
              type="button"
              onClick={onLogin}
              className="text-sm font-semibold text-blue-700 hover:text-blue-800"
            >
              Entrar
            </button>
          </nav>
        </div>
        <div className="mx-auto mt-8 max-w-6xl px-4 sm:px-6">
          <p className="border-t border-slate-100 pt-6 text-xs text-slate-500">
            © {new Date().getFullYear()} Disponzo. Todos os direitos reservados.
          </p>
        </div>
      </footer>
    </div>
  );
}
