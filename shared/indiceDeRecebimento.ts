// O índice de recebimento: como as notas se distribuem pelos dias do mês.
//
// Sai inteiro do gráfico por dia que o painel já recebe. Não precisa de
// consulta nova: é outra leitura dos mesmos números.

export type DiaRecebido = { day: number; total: number };

const NOMES_DA_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;

/**
 * Até que dia do mês já dá para contar.
 *
 * No mês em curso, até hoje: o dia que ainda não chegou não é um dia fraco. Mês
 * passado conta inteiro, e mês futuro não conta nenhum.
 */
export function diasDecorridos(year: number, month: number, hoje: Date): number {
  const diasNoMes = new Date(year, month, 0).getDate();
  const mesDeHoje = hoje.getFullYear() * 12 + hoje.getMonth();
  const mesOlhado = year * 12 + (month - 1);
  if (mesOlhado < mesDeHoje) return diasNoMes;
  if (mesOlhado > mesDeHoje) return 0;
  return Math.min(hoje.getDate(), diasNoMes);
}

function diaDaSemana(year: number, month: number, day: number) {
  return new Date(year, month - 1, day).getDay();
}

export type IndiceDoMes = {
  /** Dias de segunda a sexta já decorridos. */
  diasUteis: number;
  /** Quantos desses dias tiveram ao menos uma nota recebida. */
  diasUteisComRecebimento: number;
  /** Notas recebidas no mês, divididas pelos dias úteis decorridos. */
  mediaPorDiaUtil: number;
  melhorDia: DiaRecebido | null;
  /** O dia útil com menos notas, entre os que receberam alguma. */
  diaMaisFraco: DiaRecebido | null;
  /** A média de cada dia da semana. Domingo só entra se recebeu algo. */
  porDiaDaSemana: { nome: string; media: number; total: number; dias: number }[];
  /** O dia da semana que mais recebe, e quanto do total ele leva. */
  diaMaisForte: { nome: string; participacao: number } | null;
};

export function indiceDoMes(dias: DiaRecebido[], year: number, month: number, hoje: Date): IndiceDoMes {
  const ate = diasDecorridos(year, month, hoje);
  const decorridos = dias.filter(dia => dia.day <= ate);
  const uteis = decorridos.filter(dia => {
    const semana = diaDaSemana(year, month, dia.day);
    return semana !== 0 && semana !== 6;
  });
  const total = decorridos.reduce((soma, dia) => soma + dia.total, 0);
  const comNota = decorridos.filter(dia => dia.total > 0);
  const uteisComNota = uteis.filter(dia => dia.total > 0);
  const melhorDia = comNota.reduce<DiaRecebido | null>((melhor, dia) => (!melhor || dia.total > melhor.total ? dia : melhor), null);
  const diaMaisFraco = uteisComNota.reduce<DiaRecebido | null>((fraco, dia) => (!fraco || dia.total < fraco.total ? dia : fraco), null);

  const semana = NOMES_DA_SEMANA.map((nome, indice) => {
    const desteDia = decorridos.filter(dia => diaDaSemana(year, month, dia.day) === indice);
    const soma = desteDia.reduce((acumulado, dia) => acumulado + dia.total, 0);
    return { indice, nome, total: soma, dias: desteDia.length, media: desteDia.length ? soma / desteDia.length : 0 };
  });
  // A semana da operação começa na segunda. Domingo vai para o fim, e só
  // aparece quando alguém recebeu nota num domingo.
  const ordenada = [...semana.slice(1), semana[0]].filter(dia => dia.indice !== 0 || dia.total > 0);
  const maisForte = semana.reduce((forte, dia) => (dia.total > forte.total ? dia : forte), semana[0]);

  return {
    diasUteis: uteis.length,
    diasUteisComRecebimento: uteisComNota.length,
    mediaPorDiaUtil: uteis.length ? total / uteis.length : 0,
    melhorDia: melhorDia ? { day: melhorDia.day, total: melhorDia.total } : null,
    diaMaisFraco: diaMaisFraco ? { day: diaMaisFraco.day, total: diaMaisFraco.total } : null,
    porDiaDaSemana: ordenada.map(({ nome, media, total: soma, dias: quantos }) => ({ nome, media, total: soma, dias: quantos })),
    diaMaisForte: total > 0 ? { nome: maisForte.nome, participacao: maisForte.total / total } : null,
  };
}

/** O nome curto do dia da semana de uma data do mês: "seg", "ter"... */
export function nomeDoDiaDaSemana(year: number, month: number, day: number) {
  return NOMES_DA_SEMANA[diaDaSemana(year, month, day)].toLowerCase();
}

/**
 * Quanto um número mudou em relação ao anterior, em porcentagem.
 *
 * Null quando não há base: sair de zero para dez não é "+∞%", é um mês sem
 * comparação.
 */
export function variacaoPercentual(atual: number, anterior: number): number | null {
  if (!anterior) return null;
  return ((atual - anterior) / anterior) * 100;
}
