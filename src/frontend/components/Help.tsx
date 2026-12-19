import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Search, X } from 'lucide-react';

/**
 * Ajuda do Disponzo.
 *
 * Regra da casa: instrução nunca tampa a tela. No uso normal só aparecem
 * avisos curtos de estado; o passo a passo vive atrás do botão "?" discreto
 * (HelpButton) e na central de Ajuda (HelpView). O tour guiado só abre
 * quando a pessoa pede ("Rever tour") — nunca sozinho.
 */

export interface HelpTopic {
  id: string;
  title: string;
  /** Palavras extras para a busca (sem precisar de acento). */
  keywords: string;
  steps: string[];
  /** Só aparece para o dono da plataforma. */
  ownerOnly?: boolean;
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'primeiros-passos',
    title: 'Primeiros passos: entrar com código da empresa e PIN',
    keywords: 'login entrar acesso codigo empresa pin senha usuario primeiro',
    steps: [
      'Na tela de entrada, digite o código da sua empresa (quem te cadastrou te passa esse código).',
      'Depois escolha o seu nome na lista ou digite o seu login.',
      'Digite o seu PIN de 4 números. Ele é só seu — não compartilhe.',
      'Se errar o PIN algumas vezes, aguarde um pouco e tente de novo. Se não lembrar, peça para o administrador redefinir.',
      'Ao entrar, você cai direto na sua tela: o operador vê os serviços do dia; a gestão vê o painel completo.',
    ],
  },
  {
    id: 'agenda',
    title: 'Agenda: ver o mês, a semana e o dia',
    keywords: 'agenda calendario mes semana dia preventiva servico data',
    steps: [
      'Abra "Agenda" no menu. Você pode alternar entre Mês, Semana e Dia nos botões do topo.',
      'Use as setas para voltar ou avançar, e o botão "Hoje" para voltar ao dia atual (ele fica destacado).',
      'Cada cor é um tipo de serviço: preventiva, corretiva, inspeção e assim por diante.',
      'Toque em um dia para ver a lista de serviços daquele dia logo abaixo.',
      'Toque em um serviço para abrir os detalhes e, se for o seu trabalho, executar.',
      'Use os filtros de tipo, equipamento e unidade para limpar a visão quando tiver muita coisa.',
    ],
  },
  {
    id: 'executar-servico',
    title: 'Executar um serviço: iniciar, checklist, finalizar e parecer',
    keywords: 'executar iniciar checklist finalizar parecer mecanico os ordem servico cronometro pausa',
    steps: [
      'Abra o serviço na Agenda ou na sua tela inicial e toque em "Iniciar serviço". O cronômetro começa a contar.',
      'Se o serviço for crítico, confirme antes a trava de segurança: bloqueio de energia (LOTO), EPI e área isolada.',
      'Faça o trabalho marcando cada item do checklist. Todos precisam estar marcados para finalizar.',
      'Precisou parar? Toque em "Pausar", escreva o motivo rapidinho e retome depois — o tempo da pausa não conta.',
      'Registre as peças usadas e tire foto do defeito e do serviço pronto, se tiver.',
      'Toque em "Finalizar" e preencha o parecer: o que foi feito, o código da falha e os 5 porquês.',
      'Se a máquina parou, informe o início e o fim da parada. Depois colha a assinatura de quem recebeu e conclua.',
      'Só o mecânico executa o serviço. Se o botão estiver bloqueado para você, fale com o seu gestor.',
    ],
  },
  {
    id: 'agrupar-preventivas',
    title: 'Agrupar preventivas próximas do mesmo equipamento',
    keywords: 'agrupar juntar preventivas proximas mesmo equipamento economizar parada',
    steps: [
      'Quando duas preventivas do mesmo equipamento caem perto uma da outra, o Disponzo avisa nos Avisos.',
      'Abra o aviso para ver quais preventivas são e quantos dias de diferença há entre elas.',
      'Escolha fazer juntas (uma parada só, um checklist somado) ou manter separadas.',
      'Fazendo juntas, você economiza parada de máquina e deslocamento. A data pode ser a mais cedo, a mais tarde ou uma que você escolher.',
      'A decisão fica registrada no histórico, para ninguém se perder depois.',
    ],
  },
  {
    id: 'reagendar',
    title: 'Reagendar um serviço',
    keywords: 'reagendar mudar data adiar remarcar motivo historico',
    steps: [
      'Abra o serviço e toque em "Reagendar".',
      'Escolha a nova data e, se precisar, o novo responsável.',
      'Escreva o motivo — ele é obrigatório, para todo mundo saber por que mudou.',
      'Quem reagenda é sempre você, o usuário logado. Não dá para reagendar no nome de outra pessoa.',
      'Para ver mudanças anteriores, toque em "Histórico de reagendamentos" dentro do serviço.',
    ],
  },
  {
    id: 'permissoes',
    title: 'Permissões individuais: liberar função pessoa por pessoa',
    keywords: 'permissao permissoes liberar bloquear funcao usuario perfil individual pin',
    steps: [
      'Cada perfil (mecânico, operador, gestor...) já vem com um conjunto padrão de funções liberadas.',
      'Para ajustar uma pessoa específica, vá em Administração, "Usuários e permissões", e escolha a pessoa.',
      'Ligue ou desligue cada função no interruptor. O que foi mexido ganha o selo "Ajustado individualmente".',
      'O ajuste vale só para aquela pessoa — não muda o perfil dos outros.',
      'Para desfazer, use "Voltar ao padrão" na mesma tela: volta tudo ao padrão do perfil, só daquela pessoa.',
      'Ali também dá para definir as unidades que a pessoa enxerga e trocar ou remover o PIN dela.',
      'Funções de execução continuam sendo só do mecânico, mesmo com permissão ligada para outros perfis.',
    ],
  },
  {
    id: 'indicadores',
    title: 'MTBF, MTTR e disponibilidade, sem complicação',
    keywords: 'mtbf mttr disponibilidade indicador tempo medio falha reparo',
    steps: [
      'MTBF é o tempo médio entre uma falha e outra: quanto maior, melhor — a máquina quebra menos.',
      'MTTR é o tempo médio para consertar quando quebra: quanto menor, melhor — a equipe resolve mais rápido.',
      'Disponibilidade é o quanto do tempo a máquina esteve pronta para trabalhar, em porcentagem.',
      'Esses números nascem dos serviços concluídos e das paradas que você registra no parecer.',
      'Por isso vale preencher a parada e o código da falha direitinho: indicador bom começa no chão de fábrica.',
    ],
  },
  {
    id: 'tela-operador',
    title: 'A tela do operador',
    keywords: 'operador tela simples inicio servicos hoje atrasados botoes grandes',
    steps: [
      'Ao entrar, o operador vê uma tela simples: os serviços de hoje e os atrasados, em cartões grandes.',
      'Cada cartão tem um botão com a próxima etapa: iniciar, continuar ou dar o parecer.',
      'Os atalhos levam para a Agenda, os Avisos e esta Ajuda.',
      'Blocos extras (próximos dias, recado da gestão, meta da semana) só aparecem se a gestão ligar em "Tela dos operadores".',
      'Nada bloqueado aparece na tela do operador: ele só vê o que pode fazer.',
    ],
  },
  {
    id: 'offline',
    title: 'Trabalhar sem internet e sincronizar depois',
    keywords: 'offline sem internet sincronizar pendente fila mecanico pwa instalar',
    steps: [
      'Instale o Disponzo na tela inicial quando o navegador oferecer, para abrir como aplicativo.',
      'Sem conexão, iniciar, pausar, checklist, finalizar, foto e parecer ficam guardados neste aparelho.',
      'A faixa amarela mostra quantas ações aguardam sincronização.',
      'Ao voltar a internet, o envio acontece sozinho. Se outra pessoa mudou a OS nesse meio-tempo, o Disponzo marca conflito em vez de apagar o trabalho dela.',
      'Não limpe os dados do navegador antes de sincronizar.',
    ],
  },
  {
    id: 'integracoes',
    title: 'API e webhooks',
    keywords: 'api chave webhook integracao erp evento assinatura escopo revogar',
    steps: [
      'Somente a conta principal ou o dono criam chaves e webhooks.',
      'A chave completa e o segredo do webhook aparecem uma única vez: guarde em local seguro.',
      'Use escopos mínimos na chave e revogue se ela vazar.',
      'Webhooks avisam OS criada/concluída, preventiva vencendo e estoque baixo, com assinatura para conferir a origem.',
      'ERP específico e sensores reais não estão conectados automaticamente.',
    ],
  },
  {
    id: 'dono-empresas',
    title: 'Dono: empresas clientes',
    keywords: 'dono empresas clientes painel assinatura plano',
    ownerOnly: true,
    steps: [
      'No Painel do Dono, cada empresa cliente tem seus dados totalmente isolados das outras.',
      'Ali você acompanha plano, assinatura, usuários e equipamentos de cada empresa.',
      'Se precisar entrar numa empresa para ajudar, o acesso fica registrado na auditoria.',
    ],
  },
  {
    id: 'dono-pagamentos',
    title: 'Dono: pagamentos e inadimplência',
    keywords: 'dono pagamentos fatura cobranca inadimplente bloqueio',
    ownerOnly: true,
    steps: [
      'Acompanhe faturas, vencimentos e pagamentos de cada empresa no Painel do Dono.',
      'Empresa inadimplente pode ser bloqueada conforme a regra configurada, com aviso dentro do programa.',
      'Nenhum aviso sai por e-mail: tudo acontece nas notificações do próprio Disponzo.',
    ],
  },
  {
    id: 'dono-recuperacao',
    title: 'Dono: recuperar o acesso de um cliente',
    keywords: 'dono recuperar acesso cliente perdeu senha chave reserva superadmin',
    ownerOnly: true,
    steps: [
      'Se o cliente perder o acesso, você entra como dono (chave reserva) e redefine o acesso dele.',
      'Toda entrada sua numa empresa cliente fica registrada na auditoria, com data e o que foi feito.',
      'Use só para recuperar acesso e suporte — o dia a dia é da equipe do cliente.',
    ],
  },
  {
    id: 'dono-aprendizado',
    title: 'Dono: recursos de aprendizado (desativados por padrão)',
    keywords: 'dono aprendizado risco falha causa solucao intervalo desativado ativar',
    ownerOnly: true,
    steps: [
      'Risco de falha, sugestão de causa/solução e ajuste de intervalo nascem desligados.',
      'Só você ativa, empresa por empresa, quando houver histórico suficiente para valer a pena.',
      'São sugestões a partir do histórico registrado — nunca prometa previsão automática ao cliente.',
    ],
  },
];

const TOUR_STEPS: Array<{ title: string; text: string }> = [
  { title: 'Bem-vindo ao Disponzo', text: 'Este tour é rapidinho e só aparece quando você pede. Vamos lá?' },
  { title: 'Agenda', text: 'Na Agenda você vê mês, semana e dia, com os serviços coloridos por tipo. Toque num serviço para abrir.' },
  { title: 'Executar', text: 'O mecânico inicia, marca o checklist inteiro, finaliza e dá o parecer com assinatura. O cronômetro desconta as pausas.' },
  { title: 'Avisos', text: 'Preventiva chegando, atrasada ou agrupável aparece nos Avisos, dentro do programa — sem e-mail.' },
  { title: 'Ajuda', text: 'Travou em algo? Toque no "?" discreto da tela ou abra a Ajuda e busque pelo assunto, sem acento mesmo.' },
];

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function findTopic(topic: string): HelpTopic {
  return (
    HELP_TOPICS.find((t) => t.id === topic) ?? {
      id: topic,
      title: 'Ajuda',
      keywords: '',
      steps: [
        'Use os botões da tela para seguir o fluxo: abrir, preencher e salvar.',
        'Se algo estiver bloqueado, provavelmente é permissão do seu perfil — fale com o gestor.',
        'Na central de Ajuda você encontra o passo a passo de cada assunto.',
      ],
    }
  );
}

/** Painel de ajuda por cima da tela: fecha no X, tocando fora ou com Esc. */
function HelpPanel({ topic, onClose }: { topic: HelpTopic; onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={topic.title}>
      <button type="button" aria-label="Fechar ajuda" className="absolute inset-0 bg-slate-900/50" onClick={onClose} />
      <div className="relative max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">{topic.title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {topic.steps.map((step, i) => (
            <li key={i} className="flex gap-3 text-sm leading-relaxed text-slate-700">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export interface HelpButtonProps {
  /** Id do tópico (ex.: "agenda", "executar-servico") ou um tópico pronto. */
  topic: string | HelpTopic;
  label?: string;
  className?: string;
}

/** Botão "?" discreto: a ajuda só aparece quando a pessoa pede. */
export function HelpButton({ topic, label, className = '' }: HelpButtonProps) {
  const [open, setOpen] = useState(false);
  const resolved = typeof topic === 'string' ? findTopic(topic) : topic;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label ? `Ajuda: ${label}` : `Ajuda: ${resolved.title}`}
        title={label ?? 'Ajuda'}
        className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full px-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 ${className}`}
      >
        <CircleHelp className="h-5 w-5" />
        {label ? <span className="text-xs font-medium">{label}</span> : null}
      </button>
      {open ? <HelpPanel topic={resolved} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export interface HelpViewProps {
  features?: Record<string, boolean> | string[] | null;
  isOwner?: boolean;
}

/** Central de Ajuda: busca sem acento, tópicos numerados e tour opcional. */
export function HelpView({ isOwner = false }: HelpViewProps) {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [tourIndex, setTourIndex] = useState<number | null>(null);

  const topics = useMemo(() => {
    const visible = HELP_TOPICS.filter((t) => isOwner || !t.ownerOnly);
    const q = normalize(query);
    if (!q) return visible;
    return visible.filter(
      (t) =>
        normalize(t.title).includes(q) ||
        normalize(t.keywords).includes(q) ||
        t.steps.some((s) => normalize(s).includes(q)),
    );
  }, [query, isOwner]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Ajuda</h1>
          <p className="text-sm text-slate-500">Passo a passo curto, na linguagem do dia a dia.</p>
        </div>
        <button
          type="button"
          onClick={() => setTourIndex(0)}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Rever tour
        </button>
      </div>

      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar na ajuda (pode ser sem acento)"
          className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-11 pr-4 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
        />
      </label>

      {topics.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
          Nada encontrado para “{query}”. Tente outra palavra, como “agenda” ou “checklist”.
        </p>
      ) : (
        <ol className="space-y-2">
          {topics.map((topic, i) => {
            const open = openId === topic.id;
            return (
              <li key={topic.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : topic.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">
                    {i + 1}
                  </span>
                  <span className="flex-1 text-sm font-semibold text-slate-800">{topic.title}</span>
                  <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
                </button>
                {open ? (
                  <ol className="space-y-2.5 border-t border-slate-100 px-4 py-4">
                    {topic.steps.map((step, s) => (
                      <li key={s} className="flex gap-3 text-sm leading-relaxed text-slate-700">
                        <span className="font-bold text-emerald-700">{s + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {tourIndex !== null ? (
        <div className="fixed inset-x-0 bottom-0 z-[90] flex justify-center p-3 sm:p-4" role="dialog" aria-modal="false" aria-label="Tour guiado">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 p-5 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-bold">{TOUR_STEPS[tourIndex].title}</h2>
              <button
                type="button"
                onClick={() => setTourIndex(null)}
                aria-label="Fechar tour"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">{TOUR_STEPS[tourIndex].text}</p>
            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                {tourIndex + 1} de {TOUR_STEPS.length}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={tourIndex === 0}
                  onClick={() => setTourIndex((v) => Math.max(0, (v ?? 0) - 1))}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> Voltar
                </button>
                {tourIndex < TOUR_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setTourIndex((v) => Math.min(TOUR_STEPS.length - 1, (v ?? 0) + 1))}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-white"
                  >
                    Próximo <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTourIndex(null)}
                    className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-white"
                  >
                    Entendi
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default HelpView;
