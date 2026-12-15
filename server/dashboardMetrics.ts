import { chegouNoDia, ranquearFornecedores, recortarRanking } from "../shared/qualificacaoDoFornecedor";
import type { AppointmentStatus } from "../drizzle/schema";
import { UNIDADES, unidadePorCnpj } from "../shared/recipients";
import { notaNoEscopo, type EscopoDeEmpresas } from "../shared/empresas";

export type DashboardAppointment = {
  status: AppointmentStatus;
  scheduledFor: Date | null;
  receivedAt: Date | null;
  createdAt: Date;
  supplierName: string | null;
  invoiceSupplierName: string | null;
  invoiceTotalCents: number | null;
  /** Para qual unidade a carga foi — é por ele que a barra se divide. */
  recipientCnpj: string | null;
  /** Quantos volumes a nota trouxe. Nem toda nota informa. */
  invoiceVolumeCount: number | null;
  /** O CNPJ de quem emitiu — é por ele que o fornecedor é identificado. */
  invoiceSupplierCnpj: string | null;
  /** O horário agendado nunca foi combinado com ninguém. */
  semAgendamento?: boolean | null;
  /** A categoria da recusa, quando houve. */
  rejectionReasonCode?: string | null;
  /** Quando a nota mudou de estado pela última vez — é quando a recusa aconteceu. */
  updatedAt?: Date | null;
  /** As datas confirmadas que passaram sem a carga chegar, vindas do histórico. */
  datasFuradas?: Date[] | null;
};

/**
 * A sigla da unidade que recebeu, ou "Outros".
 *
 * Nota do acervo antigo pode ter vindo sem destinatário reconhecido, e ela não
 * pode sumir da contagem: some do gráfico e o total do dia deixa de bater com o
 * número de notas recebidas, que é o pior jeito de um painel mentir.
 */
const OUTROS = "Outros";

export function siglaDaUnidade(recipientCnpj: string | null): string {
  return unidadePorCnpj(recipientCnpj)?.sigla ?? OUTROS;
}

/**
 * As colunas da barra empilhada, na ordem fixa em que a operação as lê.
 *
 * Só as unidades da empresa que está olhando: o painel da Amil não ganha uma
 * coluna "LLT" zerada, que seria dizer a ela que existe outro cliente. "Outros"
 * fica só onde cabe — o acervo antigo sem destinatário é da Amil, e as outras
 * empresas não têm nota sem unidade.
 */
export function siglasDoEscopo(empresas: EscopoDeEmpresas): string[] {
  const unidades = UNIDADES.filter(unidade => !empresas || empresas.includes(unidade.empresa)).map(unidade => unidade.sigla);
  return !empresas || empresas.includes("amil") ? [...unidades, OUTROS] : unidades;
}

/** Todas as colunas, para quem enxerga tudo. */
export const SIGLAS_DAS_UNIDADES = siglasDoEscopo(null);

type BarraDoGrafico = { label: string; total: number; volumes: number } & Record<string, number | string>;

function barraVazia(label: string, siglas: string[]): BarraDoGrafico {
  const barra = { label, total: 0, volumes: 0 } as BarraDoGrafico;
  for (const sigla of siglas) barra[sigla] = 0;
  return barra;
}

export type DashboardPeriod = {
  month: number;
  year: number;
  /** Um dia do mês, quando o painel olha para uma data só. */
  day?: number | null;
  now?: Date;
  /**
   * De quais empresas é o painel. Sem isto, o painel é de todas — só o
   * administrador chega a ele assim.
   */
  empresas?: EscopoDeEmpresas;
  /**
   * A sigla de uma unidade, quando o painel olha só para ela. O recorte vale
   * para tudo — cartões, gráficos e ranking —, e não só para a barra.
   */
  unidade?: string | null;
};

/**
 * O período com que o painel se compara: o mesmo trecho do mês anterior.
 *
 * No mês que está em curso, o mês anterior inteiro seria uma comparação
 * desonesta — quinze dias contra trinta. Então vai até o mesmo dia de lá. Com
 * um dia escolhido, é o mesmo dia do mês anterior (ou o último, se lá não
 * houver).
 */
export function periodoAnterior(period: { month: number; year: number; day: number | null }, now: Date) {
  const inicio = new Date(period.year, period.month - 2, 1);
  const diasNoAnterior = new Date(period.year, period.month - 1, 0).getDate();
  if (period.day) {
    const dia = Math.min(period.day, diasNoAnterior);
    return { start: new Date(inicio.getFullYear(), inicio.getMonth(), dia), end: new Date(inicio.getFullYear(), inicio.getMonth(), dia + 1) };
  }
  const emCurso = now.getFullYear() === period.year && now.getMonth() + 1 === period.month;
  const ate = emCurso ? Math.min(now.getDate(), diasNoAnterior) : diasNoAnterior;
  return { start: inicio, end: new Date(inicio.getFullYear(), inicio.getMonth(), ate + 1) };
}

/** Quantas entregas tinham data combinada, e em quantas a carga chegou no dia. */
function contarNoDia(items: DashboardAppointment[]) {
  let combinadas = 0;
  let noDia = 0;
  for (const item of items) {
    const chegou = chegouNoDia({ cnpj: item.invoiceSupplierCnpj, nome: item.invoiceSupplierName, status: item.status, scheduledFor: item.scheduledFor, receivedAt: item.receivedAt, semAgendamento: item.semAgendamento });
    if (chegou === null) continue;
    combinadas += 1;
    if (chegou) noDia += 1;
  }
  return { combinadas, noDia };
}

/** Os rótulos do gráfico por mês, curtos porque são doze numa linha só. */
const MONTH_LABELS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

function isWithinPeriod(date: Date | null, start: Date, end: Date) {
  return Boolean(date && date >= start && date < end);
}

/**
 * De quem é a entrega.
 *
 * Do emitente da nota, e não da conta que lançou o agendamento. Eram tratados
 * como a mesma coisa, e por isso o operador do sistema aparecia em primeiro
 * lugar no ranking de fornecedores: as notas que ele lança à mão carregam o
 * usuário dele como "fornecedor". O nome do emitente vem do XML; o da conta só
 * serve quando não há emitente — nota de serviço, por exemplo.
 */
function supplierLabel(item: DashboardAppointment) {
  return item.invoiceSupplierName?.trim() || item.supplierName?.trim() || "Fornecedor não informado";
}

export function buildDashboardMetrics(todas: DashboardAppointment[], period: DashboardPeriod) {
  // O corte é feito aqui, antes de qualquer conta, e não no fim: o ranking de
  // fornecedores, o tempo de espera e os totais saem todos do mesmo conjunto.
  // Filtrar só o gráfico deixaria o nome de um fornecedor da LLT no ranking da
  // Amil.
  const empresas = period.empresas ?? null;
  const todasDoEscopo = todas.filter(item => notaNoEscopo(empresas, item.recipientCnpj));
  const siglasDaEmpresa = siglasDoEscopo(empresas);
  // Uma unidade que não é da empresa não recorta nada: vira o painel inteiro,
  // e não um painel zerado que parece falta de dados.
  const unidade = period.unidade && siglasDaEmpresa.includes(period.unidade) ? period.unidade : null;
  const items = unidade ? todasDoEscopo.filter(item => siglaDaUnidade(item.recipientCnpj) === unidade) : todasDoEscopo;
  const siglas = unidade ? [unidade] : siglasDaEmpresa;
  const daysInMonth = new Date(period.year, period.month, 0).getDate();
  // Um dia que não existe no mês escolhido — 31 em setembro, 30 em fevereiro —
  // não pode virar um período vazio: aí o painel mostra o mês inteiro.
  const day = period.day && period.day >= 1 && period.day <= daysInMonth ? period.day : null;
  const start = day ? new Date(period.year, period.month - 1, day) : new Date(period.year, period.month - 1, 1);
  const end = day ? new Date(period.year, period.month - 1, day + 1) : new Date(period.year, period.month, 1);
  const now = period.now ?? new Date();
  const dailyReceived: (BarraDoGrafico & { day: number })[] = Array.from({ length: daysInMonth }, (_, index) => ({
    day: index + 1,
    ...barraVazia(`${String(index + 1).padStart(2, "0")}/${String(period.month).padStart(2, "0")}`, siglas),
  }));
  const monthlyReceived: (BarraDoGrafico & { month: number })[] = MONTH_LABELS.map((label, index) => ({
    month: index + 1,
    ...barraVazia(label, siglas),
  }));
  const receivedBySupplier = new Map<string, number>();
  const pending = items.filter(item => item.status === "pending");
  const scheduled = items.filter(item => item.status === "scheduled" && isWithinPeriod(item.scheduledFor, start, end));
  const scheduledCount = scheduled.length;
  const received = items.filter(item => isWithinPeriod(item.receivedAt, start, end));

  const monthStart = new Date(period.year, period.month - 1, 1);
  const monthEnd = new Date(period.year, period.month, 1);
  const yearStart = new Date(period.year, 0, 1);
  const yearEnd = new Date(period.year + 1, 0, 1);
  items.forEach(item => {
    const receivedAt = item.receivedAt;
    if (!receivedAt) return;
    const sigla = siglaDaUnidade(item.recipientCnpj);
    const volumes = item.invoiceVolumeCount ?? 0;
    if (isWithinPeriod(receivedAt, monthStart, monthEnd)) {
      const barra = dailyReceived[receivedAt.getDate() - 1]!;
      barra.total += 1;
      barra.volumes += volumes;
      barra[sigla] = (barra[sigla] as number) + 1;
    }
    // A leitura por mês é do ano inteiro: é ela que mostra o ano tomando forma.
    if (isWithinPeriod(receivedAt, yearStart, yearEnd)) {
      const barra = monthlyReceived[receivedAt.getMonth()]!;
      barra.total += 1;
      barra.volumes += volumes;
      barra[sigla] = (barra[sigla] as number) + 1;
    }
  });

  received.forEach(item => {
    const supplier = supplierLabel(item);
    receivedBySupplier.set(supplier, (receivedBySupplier.get(supplier) ?? 0) + 1);
  });

  const anterior = periodoAnterior({ month: period.month, year: period.year, day }, now);
  const receivedAntes = items.filter(item => isWithinPeriod(item.receivedAt, anterior.start, anterior.end));
  const rejeitadas = items.filter(item => item.status === "rejected" && isWithinPeriod(item.updatedAt ?? null, start, end));

  const waitMinutes = pending.reduce((total, item) => total + Math.max(0, Math.floor((now.getTime() - item.createdAt.getTime()) / 60_000)), 0);
  const averageWaitMinutes = pending.length ? Math.round(waitMinutes / pending.length) : 0;

  return {
    period: { month: period.month, year: period.year, day },
    pendingCount: pending.length,
    scheduledCount,
    receivedCount: received.length,
    pendingTotalCents: pending.reduce((sum, item) => sum + (item.invoiceTotalCents ?? 0), 0),
    scheduledTotalCents: scheduled.reduce((sum, item) => sum + (item.invoiceTotalCents ?? 0), 0),
    receivedTotalCents: received.reduce((sum, item) => sum + (item.invoiceTotalCents ?? 0), 0),
    // Volumes e a divisão por unidade no período escolhido: é o que o gráfico
    // mostra dia a dia, somado, para quem quer o número e não a forma.
    receivedVolumes: received.reduce((sum, item) => sum + (item.invoiceVolumeCount ?? 0), 0),
    receivedPorUnidade: siglas.map(sigla => {
      const daUnidade = received.filter(item => siglaDaUnidade(item.recipientCnpj) === sigla);
      return {
        sigla,
        notas: daUnidade.length,
        volumes: daUnidade.reduce((sum, item) => sum + (item.invoiceVolumeCount ?? 0), 0),
        valorCents: daUnidade.reduce((sum, item) => sum + (item.invoiceTotalCents ?? 0), 0),
        notasAntes: receivedAntes.filter(item => siglaDaUnidade(item.recipientCnpj) === sigla).length,
        ...contarNoDia(daUnidade),
      };
    }),
    /** A unidade que o painel está recortando, ou null para todas. */
    unidade,
    /** As unidades que a pessoa pode escolher no filtro. */
    unidadesDisponiveis: siglasDaEmpresa.filter(sigla => sigla !== OUTROS),
    /** Entregas com data combinada no período, e quantas chegaram no dia. */
    noDiaCombinado: contarNoDia(received),
    /**
     * Onde estão as notas do período. As pendentes não têm data: entram todas,
     * como no cartão de pendentes. As recebidas se dividem entre as que ainda
     * estão na conferência e as já concluídas.
     */
    situacao: {
      pendentes: pending.length,
      agendadas: scheduledCount,
      recebidas: received.filter(item => item.status !== "completed").length,
      concluidas: received.filter(item => item.status === "completed").length,
      recusadas: rejeitadas.length,
    },
    /** O mesmo trecho do mês anterior, para os cartões dizerem se subiu ou caiu. */
    /**
     * Quantas das notas recebidas no período entraram sem agendamento — a
     * carga que chegou sem data combinada.
     */
    semAgendamento: { notas: received.filter(item => item.semAgendamento).length, recebidas: received.length },
    anterior: {
      inicio: anterior.start,
      fim: anterior.end,
      // O trecho em números, contados no relógio do servidor. A data em si
      // chega ao navegador no fuso dele, e meia-noite de 1º de novembro aqui
      // vira 31 de outubro lá — o rótulo sai destes números, não dela.
      mes: anterior.start.getMonth() + 1,
      deDia: anterior.start.getDate(),
      ateDia: new Date(anterior.end.getTime() - 1).getDate(),
      umDia: Boolean(day),
      semAgendamento: receivedAntes.filter(item => item.semAgendamento).length,
      notas: receivedAntes.length,
      volumes: receivedAntes.reduce((sum, item) => sum + (item.invoiceVolumeCount ?? 0), 0),
      valorCents: receivedAntes.reduce((sum, item) => sum + (item.invoiceTotalCents ?? 0), 0),
      ...contarNoDia(receivedAntes),
    },
    dailyReceived,
    monthlyReceived,
    // A qualificação olha o período inteiro escolhido, e não só o que foi
    // recebido: a entrega recusada nunca é recebida, e é justamente ela que
    // precisa pesar na nota do fornecedor.
    //
    // A ausência também entra por conta própria. A nota remarcada volta para
    // "agendada" e perde o desfecho, então o fornecedor que não apareceu
    // nenhuma vez sumia do card inteiro — onze notas, onze faltas, e uma lista
    // onde ele não existia. A falta é do dia que ficou vazio, e é no mês desse
    // dia que ela aparece.
    qualificacao: recortarRanking(
      ranquearFornecedores(
      items
        .map(item => ({ item, furadas: (item.datasFuradas ?? []).filter(dia => isWithinPeriod(dia, start, end)).length }))
        .filter(
          ({ item, furadas }) =>
            furadas > 0 || isWithinPeriod(item.receivedAt, start, end) || (item.status === "rejected" && isWithinPeriod(item.updatedAt ?? null, start, end)),
        )
        .map(({ item, furadas }) => ({
          cnpj: item.invoiceSupplierCnpj,
          nome: item.invoiceSupplierName,
          status: item.status,
          scheduledFor: item.scheduledFor,
          receivedAt: item.receivedAt,
          semAgendamento: item.semAgendamento,
          rejectionReasonCode: item.rejectionReasonCode,
          datasFuradas: furadas,
        })),
      ),
    ),
    topSuppliers: Array.from(receivedBySupplier, ([name, notesReceived]) => ({ name, notesReceived }))
      .sort((a, b) => b.notesReceived - a.notesReceived || a.name.localeCompare(b.name, "pt-BR"))
      .slice(0, 5),
    averageWaitMinutes,
    pendingBasis: pending.length,
  };
}
