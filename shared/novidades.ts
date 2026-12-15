// As novidades do portal, mostradas numa janela logo depois do login.
//
// Cada pessoa vê cada novidade uma vez só: ao fechar a janela, fica gravada a
// última que ela viu (users.ultimaNovidadeVista). Uma novidade nova entra no
// fim da lista, com um id que nunca muda.

export type PerfilDaNovidade = "admin" | "operator" | "planejador" | "planejador_leitura" | "supplier" | "portaria" | "operacao";

export type Novidade = {
  /** Fixo para sempre: é ele que fica gravado como "já vista". */
  id: string;
  /** AAAA-MM-DD, o dia em que entrou no ar. */
  data: string;
  titulo: string;
  texto: string;
  perfis: readonly PerfilDaNovidade[];
  /**
   * "mensagem" é um recado da equipe (boas-festas, por exemplo), com visual e
   * assinatura próprios; o padrão é uma atualização do portal.
   */
  tipo?: "atualizacao" | "mensagem";
  /** Quem assina a mensagem. */
  assinatura?: string;
  /** AAAA-MM-DD: depois deste dia, quem ainda não viu não vê mais. */
  ate?: string;
};

const MESA: readonly PerfilDaNovidade[] = ["admin", "operator", "planejador", "planejador_leitura"];

/** Em ordem de entrada no ar: a mais nova sempre no fim. */
export const NOVIDADES: readonly Novidade[] = [
  {
    id: "2026-11-19-xml-incompleto",
    data: "2026-11-19",
    titulo: "Aviso de XML incompleto",
    texto: "Ao escolher o XML da nota, o portal avisa na hora se ele vier sem o destinatário ou sem o valor total, antes de enviar.",
    perfis: ["supplier"],
  },
  {
    id: "2026-11-26-corrigir-email",
    data: "2026-11-26",
    titulo: "Corrigir o e-mail de uma conta",
    texto: "Na tela de Acessos, o botão Corrigir e-mail troca o e-mail de login de quem se cadastrou com o endereço errado.",
    perfis: ["admin"],
  },
  {
    id: "2026-12-09-resgatar-nota",
    data: "2026-12-09",
    titulo: "Planejador resgata nota recusada",
    texto: "O planejamento também pode resgatar uma nota recusada, pelo botão Resgatar, e ela volta para a fila.",
    perfis: ["admin", "planejador"],
  },
  {
    id: "2026-12-09-grafico-recebimentos",
    data: "2026-12-09",
    titulo: "Dashboard mais organizado",
    texto: "O gráfico de recebimentos mostra as unidades lado a lado, em 3D, só até o dia de hoje, e o portal ocupa a largura toda da tela.",
    perfis: MESA,
  },
  {
    id: "2026-12-10-emails-de-aviso",
    data: "2026-12-10",
    titulo: "E-mails extras de aviso",
    texto: "Cadastre até 3 e-mails que também recebem os avisos de agendamento, remarcação e recusa: clique no seu nome, no canto superior direito, e escolha E-mails de aviso.",
    perfis: ["supplier", "admin"],
  },
  {
    id: "2026-12-15-danfe",
    data: "2026-12-15",
    titulo: "DANFE e XML direto na nota",
    texto: "Os botões DANFE e XML, na linha de cada nota, baixam o DANFE oficial em PDF e o XML com um clique.",
    perfis: [...MESA, "supplier"],
  },
  {
    id: "2026-12-boas-festas-fornecedores",
    data: "2026-12-15",
    tipo: "mensagem",
    titulo: "Obrigado pela parceria em 2026!",
    texto:
      "Queremos agradecer de coração a cada fornecedor que caminhou com a gente neste ano. Cada nota enviada, cada entrega agendada e cada caminhão que chegou no horário fizeram a nossa operação acontecer — e nada disso seria possível sem a sua parceria.\n\n" +
      "Que o Natal traga paz, saúde e momentos de alegria ao lado de quem você ama, e que 2027 chegue com ainda mais parceria, conquistas e boas entregas.\n\n" +
      "Feliz Natal e um próspero Ano Novo!",
    assinatura: "Kevyn Mariano",
    // Sai do ar no dia 4 de janeiro: o 3 é o último dia em que aparece.
    ate: "2027-01-03",
    perfis: ["supplier"],
  },
  {
    id: "2026-12-boas-festas-planejadores",
    data: "2026-12-15",
    tipo: "mensagem",
    titulo: "Obrigado por tudo em 2026!",
    texto:
      "Mais um ano de muito trabalho chega ao fim, e quero agradecer a cada um de vocês pela dedicação. Obrigado por cada agenda organizada, cada nota tratada e cada problema resolvido com cuidado — foi esse empenho que fez o RVDlog+ funcionar todos os dias.\n\n" +
      "Que o Natal renove as energias e traga paz para vocês e suas famílias, e que 2027 seja um ano de saúde, conquistas e muitas alegrias.\n\n" +
      "Feliz Natal e um próspero Ano Novo!",
    assinatura: "Kevyn Mariano",
    // Sai do ar no dia 4 de janeiro: o 3 é o último dia em que aparece.
    ate: "2027-01-03",
    perfis: ["planejador", "planejador_leitura"],
  },
  {
    id: "2026-12-boas-festas-operadores",
    data: "2026-12-15",
    tipo: "mensagem",
    titulo: "Obrigado por estarem comigo em 2026!",
    texto:
      "Este ano foi de muito trabalho, e cada um de vocês fez a diferença. Obrigado por cada nota recebida, cada agendamento conferido, cada carga recebida com cuidado e por cada dia em que a gente resolveu junto o que parecia impossível. O RVDlog+ só funciona porque vocês fazem a operação acontecer.\n\n" +
      "Que o Natal traga descanso, paz e muita alegria para vocês e suas famílias, e que 2027 venha com saúde, conquistas e ainda mais parceria no nosso dia a dia.\n\n" +
      "Feliz Natal e um próspero Ano Novo!",
    assinatura: "Kevyn Mariano",
    // Sai do ar no dia 4 de janeiro: o 3 é o último dia em que aparece.
    ate: "2027-01-03",
    // O administrador trabalha junto com os operadores: recebe a mesma mensagem.
    perfis: ["operator", "admin"],
  },
  {
    id: "2026-12-boas-festas-portaria",
    data: "2026-12-15",
    tipo: "mensagem",
    titulo: "Obrigado por cuidarem da nossa entrada em 2026!",
    texto:
      "Vocês são o primeiro rosto que cada motorista encontra, e o cuidado de vocês no portão faz toda a diferença. Obrigado por cada entrada registrada, cada liberação conferida e pela atenção de todos os dias, faça sol ou faça chuva.\n\n" +
      "Que o Natal traga paz, saúde e momentos especiais ao lado de quem vocês amam, e que 2027 seja um ano de muitas conquistas e alegrias.\n\n" +
      "Feliz Natal e um próspero Ano Novo!",
    assinatura: "Kevyn Mariano",
    // Sai do ar no dia 4 de janeiro: o 3 é o último dia em que aparece.
    ate: "2027-01-03",
    perfis: ["portaria"],
  },
  {
    id: "2026-12-15-dashboard-indice",
    data: "2026-12-15",
    titulo: "Dashboard novo, com índice de recebimento",
    texto:
      "O Dashboard ganhou cartões e gráficos em 3D e o índice de recebimento: média por dia útil, melhor e pior dia, calendário do mês e média por dia da semana. " +
      "Dá para filtrar por unidade e clicar num dia, num cartão ou numa fatia da rosca para ver o detalhe. " +
      "O administrador vê LLT, RVD e Amil; operadores e planejadores veem só a empresa em que trabalham.",
    perfis: MESA,
  },
];

/** Para quem nunca fechou a janela: só o que entrou no ar nestes últimos dias. */
const DIAS_PARA_QUEM_NUNCA_VIU = 30;

/**
 * As novidades que esta pessoa ainda não viu.
 *
 * Só as do perfil dela, e só as que vieram depois da última que ela viu. Quem
 * nunca viu nenhuma — conta nova ou antiga — vê as dos últimos 30 dias, e não
 * o histórico inteiro do portal.
 */
export function novidadesNaoVistas(perfil: string, ultimaVista: string | null | undefined, hoje: Date = new Date(), lista: readonly Novidade[] = NOVIDADES): Novidade[] {
  const posicao = ultimaVista ? lista.findIndex(novidade => novidade.id === ultimaVista) : -1;
  const limite = new Date(hoje.getTime() - DIAS_PARA_QUEM_NUNCA_VIU * 86_400_000).toISOString().slice(0, 10);
  const hojeIso = hoje.toISOString().slice(0, 10);
  return lista.filter((novidade, indice) => {
    if (!novidade.perfis.includes(perfil as PerfilDaNovidade)) return false;
    if (novidade.ate && hojeIso > novidade.ate) return false;
    if (posicao >= 0) return indice > posicao;
    return novidade.data >= limite;
  });
}

/** O id que fica gravado ao fechar a janela: o da última novidade da lista. */
export function ultimaNovidade(lista: readonly Novidade[] = NOVIDADES): string | null {
  return lista.length ? lista[lista.length - 1].id : null;
}
