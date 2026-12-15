import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import type { AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql2";
import { customAlphabet, nanoid } from "nanoid";
import {
  buscasPelaChave,
  feedbacks,
  appointments,
  appointmentMessages,
  appointmentMessageVersions,
  appointmentStatusHistory,
  appointmentInternalNoteReads,
  appointmentMessageReads,
  appointmentInternalNotes,
  appointmentSuggestions,
  attendanceEvents,
  attendances,
  passwordResetTokens,
  pushSubscriptions,
  type AppointmentSource,
  type AppointmentStatus,
  type AttendanceClassification,
  type AttendanceClassificationDetail,
  type AttendanceEventType,
  type AttendanceServiceType,
  type AttendanceStatus,
  type InsertUser,
  type SuggestionStatus,
  type UserAccessStatus,
  type UserRole,
  users,
  purchaseOrderItems,
  backupRuns,
  systemAlerts,
} from "../drizzle/schema";
import { ENV } from "./_core/env";
import { normalizeCnpj } from "./fiscalFilters";
import { termosDaBusca } from "../shared/termosDaBusca";
import { BASE_DA_DATA_PADRAO, type BaseDaData } from "../shared/baseDaData";
import { getUnscheduledReceiptRegisteredAt } from "./receiptTiming";
import { getReceiptTimestampForStatus } from "./receiptStatus";
import { getSaoPauloDayRange } from "../shared/dateFilters";
import { condicaoDaEmpresa } from "./condicaoDeEmpresa";
import { STATUS_RECEBIDOS_SEM_AGENDA } from "../shared/recebimentoSemAgendamento";
import { empresaDoCnpj, EMPRESAS, gravarEmpresas, type CodigoDaEmpresa, type EscopoDeEmpresas } from "../shared/empresas";
import type { ChaveDeDuplicidade } from "../shared/duplicidadeDeNota";
import { copiaQueFica, copiasQueSaem } from "../shared/copiaQueFica";
import { notasDoCalendario, propostasNoPeriodo } from "../shared/dataDoCalendario";
import { ehDoPlanejamento, sugestaoPrioritaria } from "../shared/prioridadeDaSugestao";
import type { Situacao } from "../shared/presenca";
import { ehNotaValida } from "../shared/notaDoPortal";
import { furouOCompromisso } from "../shared/qualificacaoDoFornecedor";

/**
 * Como o portal segura a conexão com o banco o dia inteiro.
 *
 * O padrão do driver abre conexões e as guarda paradas para sempre. Só que
 * quem está do outro lado não pensa assim: o MySQL derruba conexão ociosa
 * depois do seu `wait_timeout`, e a rede do provedor derruba antes disso. A
 * conexão morta continua no bolso do driver, que a entrega para a próxima
 * consulta como se estivesse boa — e a tela quebra com um erro de socket
 * fechado que ninguém consegue reproduzir.
 *
 * O `keepAlive` mantém o canal vivo no nível do TCP; o `idleTimeout` devolve a
 * conexão parada antes que o outro lado a derrube; o `maxIdle` menor que o
 * `connectionLimit` deixa o pico de movimento passar sem manter tudo aberto
 * depois. O `connectTimeout` existe para o banco fora do ar falhar em dez
 * segundos, e não prender a requisição até o navegador desistir.
 */
const CONEXOES_DO_POOL = {
  connectionLimit: 10,
  // Duas conexões paradas, e não quatro: cada uma custa memória dos dois lados,
  // e memória é a maior linha da conta do servidor. O pico continua podendo
  // abrir dez.
  maxIdle: 2,
  idleTimeout: 60_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  connectTimeout: 10_000,
} as const;

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle({ connection: { uri: process.env.DATABASE_URL, ...CONEXOES_DO_POOL } });
    } catch (error) {
      console.warn("[Database] Falha ao iniciar a conexão:", error);
      _db = null;
    }
  }
  return _db;
}

/**
 * O banco responde?
 *
 * É o que a verificação de saúde precisa saber: processo de pé com banco
 * inalcançável serve erro em toda tela, e para quem está de fora isso é o
 * sistema fora do ar. Uma consulta trivial basta — o que se mede é se a
 * conexão vai e volta, não o que ela traz.
 */
export async function bancoRespondendo(): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return false;
    await db.execute(sql`select 1`);
    return true;
  } catch (erro) {
    console.error("[Database] não respondeu:", erro);
    return false;
  }
}

/**
 * Fecha o pool na saída, para o banco não ficar com conexões de um processo
 * que já morreu ocupando o limite dele até expirarem sozinhas.
 */
export async function fecharBanco(): Promise<void> {
  const aberto = _db;
  _db = null;
  if (!aberto) return;
  try {
    // O driver tem as duas caras: a de callback e a de promessa. Aceitar as
    // duas evita ficar esperando para sempre por um retorno que não vem.
    const fechar = aberto.$client as unknown as { end: (cb?: (erro?: unknown) => void) => unknown };
    await new Promise<void>((resolve, reject) => {
      const retorno = fechar.end(erro => (erro ? reject(erro) : resolve()));
      if (retorno && typeof (retorno as Promise<void>).then === "function") {
        (retorno as Promise<void>).then(() => resolve(), reject);
      }
    });
  } catch (erro) {
    console.warn("[Database] falha ao fechar o pool:", erro);
  }
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("O identificador do usuário é obrigatório.");
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const values: InsertUser = { ...user, lastSignedIn: user.lastSignedIn ?? new Date() };
  const updateSet: Record<string, unknown> = {
    name: user.name ?? null,
    email: user.email ?? null,
    loginMethod: user.loginMethod ?? null,
    lastSignedIn: values.lastSignedIn,
  };

  if (user.role !== undefined) updateSet.role = user.role;
  if (user.passwordHash !== undefined) updateSet.passwordHash = user.passwordHash;
  if (user.openId === ENV.ownerOpenId) updateSet.role = "admin";

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getUserById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return result[0];
}

export async function getUserByEmail(email: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return result[0];
}

export async function getUserByCompanyCnpj(companyCnpj: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.companyCnpj, companyCnpj)).limit(1);
  return result[0];
}

export async function createLocalUser(input: {
  email: string;
  role: UserRole;
  passwordHash: string;
  name?: string;
  companyName?: string;
  companyCnpj?: string;
  accessStatus?: UserAccessStatus;
  /** Para quais empresas da operação a conta trabalha (só cargos de mesa). */
  empresasOperadas?: readonly string[] | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const values: InsertUser = {
    openId: `rvd-${nanoid(18)}`,
    email: input.email,
    name: input.name?.trim() || input.email.split("@")[0],
    companyName: input.companyName?.trim() || null,
    companyCnpj: input.companyCnpj || null,
    loginMethod: "rvd-password",
    passwordHash: input.passwordHash,
    role: input.role,
    empresasOperadas: input.empresasOperadas?.length ? gravarEmpresas(input.empresasOperadas) : null,
    accessStatus: input.accessStatus ?? "approved",
    lastSignedIn: new Date(),
  };
  const result = await db.insert(users).values(values);
  return (await getUserById(Number(result[0].insertId)))!;
}

/**
 * O sinal de que a conta ainda está em uso.
 *
 * Separado do login: quem entrou às sete e fechou o navegador às oito
 * continuaria "no sistema" o dia inteiro se a tela olhasse para `lastSignedIn`.
 * Quem chama é que decide a frequência — aqui só se grava.
 */
export async function gravarSinalDePresenca(id: number, agora: Date = new Date()) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ vistoEm: agora }).where(eq(users.id, id));
}

/** O que a pessoa escolheu dizer de si: disponível, ocupado, ausente. */
export async function definirSituacaoDoUsuario(input: { userId: number; situacao: Situacao }) {
  const db = await getDb();
  if (!db) return;
  // O sinal vai junto: quem acabou de escolher a situação está ali agora, e
  // sem isto a escolha nasceria "desconectada" até o próximo sinal.
  await db.update(users).set({ situacao: input.situacao, vistoEm: new Date() }).where(eq(users.id, input.userId));
}

/**
 * Entrar já é estar online, e começa do zero.
 *
 * A situação escolhida vale para a sessão, e não para sempre: quem marcou
 * "ocupado" ontem à tarde e entra hoje de manhã não está ocupado — está
 * começando o dia. Zerar na entrada é o que impede o rótulo de envelhecer.
 */
export async function touchUserSignIn(id: number) {
  const db = await getDb();
  if (!db) return;
  const agora = new Date();
  await db.update(users).set({ lastSignedIn: agora, vistoEm: agora, saiuEm: null, situacao: "disponivel" }).where(eq(users.id, id));
}

/**
 * Saiu: para de contar como presente na mesma hora.
 *
 * Sem esta marca, quem encerra a sessão continuaria "no sistema" pelos cinco
 * minutos da janela de presença — e a tela diria que dá para chamar alguém que
 * já fechou o navegador. O horário do último sinal fica: "visto às 17:40" é
 * mais útil do que não dizer nada.
 */
export async function marcarSaidaDoUsuario(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ saiuEm: new Date(), situacao: "disponivel" }).where(eq(users.id, id));
}

export type AppointmentFilters = {
  /** De onde a nota veio: portal, XML manual, acervo importado ou nota de serviço. */
  source?: AppointmentSource;
  /** Fila do que ainda vai acontecer: o mais próximo primeiro. */
  futuroPrimeiro?: boolean;
  /** Quantas linhas trazer. Sem isto a tela recebia a tabela inteira. */
  limit?: number;
  offset?: number;
  /** Owners whose appointments the caller may see; empty means no access. */
  supplierIds?: number[];
  supplierId?: number;
  /**
   * De qual empresa a mesa está olhando. Sem isto a lista é de todas, e só o
   * administrador chega a ela assim.
   */
  empresas?: EscopoDeEmpresas;
  status?: AppointmentStatus;
  date?: string;
  invoiceNumber?: string;
  supplierName?: string;
  recipientCnpj?: string;
  /** Uma escolha de grupo vira vários CNPJs; qualquer um deles serve. */
  recipientCnpjs?: string[];
  /** Parte do pedido de compra. */
  purchaseOrder?: string;
  /** Código SAP do material, procurado entre os itens da nota. */
  sapCode?: string;
  /** CNPJ de quem emitiu, com ou sem pontuação. */
  supplierCnpj?: string;
  /** Quantos itens a nota tem, comparados por este operador. */
  itemCountOperator?: ">=" | "<=" | "=";
  itemCount?: number;
  /** Intervalo de datas do agendamento, em dias de São Paulo. */
  dateStart?: string;
  dateEnd?: string;
  /** Uma busca só, para quem não sabe em qual campo o que procura está. */
  busca?: string;
  /** Quando a nota entrou no backlog, em dias de São Paulo. */
  backlogStart?: string;
  backlogEnd?: string;
  /** Por qual coluna a tela pediu para ordenar, e em que sentido. */
  ordenarPor?: string;
  ordem?: "asc" | "desc";
  /** Só notas com pedido de urgência. */
  onlyUrgent?: boolean;
  /** Pré-nota: confirmada, pendente, ou tanto faz. */
  preNote?: "done" | "pending";
  /** Tira o backlog da lista: ele tem aba e fila próprias. */
  excludeBacklog?: boolean;
  /**
   * Tira as notas de serviço da lista de produtos.
   *
   * Serviço e produto são duas operações diferentes: uma tem carga, doca e
   * conferência de volume; a outra é um documento que passa pelo mesmo
   * recebimento porque também vira lançamento no SAP. Misturadas na mesma fila,
   * a nota de serviço aparecia no meio do que a doca tem para receber e
   * atrapalhava a leitura — o filtro de Serviço já dizia "você está vendo as
   * notas de serviço, não as de produto", e o contrário não era verdade.
   */
  excluirServico?: boolean;
};

/**
 * As condições que os filtros da tela e do relatório têm em comum.
 *
 * Ficam aqui, e não repetidas nos dois lugares, porque a pergunta é a mesma:
 * "esta nota casa com o que a pessoa digitou?". Duas cópias divergiriam no dia
 * em que uma delas ganhasse um filtro novo.
 */
function condicoesDeBusca(filtros: AppointmentFilters) {
  const condicoes = [];
  if (filtros.purchaseOrder) condicoes.push(like(appointments.purchaseOrder, `%${filtros.purchaseOrder.trim()}%`));
  // O código SAP mora dentro dos itens, em JSON. JSON_SEARCH olha só o campo
  // sapCode de cada item: um LIKE no JSON inteiro casaria com preço e descrição.
  if (filtros.sapCode) {
    const procurado = `%${filtros.sapCode.replace(/\s/g, "")}%`;
    condicoes.push(sql`JSON_SEARCH(${appointments.invoiceItemsJson}, 'one', ${procurado}, NULL, '$[*].sapCode') IS NOT NULL`);
  }
  if (filtros.supplierCnpj) {
    const digitos = normalizeCnpj(filtros.supplierCnpj);
    if (digitos) condicoes.push(or(like(appointments.invoiceSupplierCnpj, `%${digitos}%`), like(users.companyCnpj, `%${digitos}%`)));
  }
  if (filtros.itemCount !== undefined && Number.isFinite(filtros.itemCount)) {
    const quantidade = Math.trunc(filtros.itemCount);
    const itens = sql`COALESCE(JSON_LENGTH(${appointments.invoiceItemsJson}), 0)`;
    condicoes.push(filtros.itemCountOperator === "<=" ? sql`${itens} <= ${quantidade}` : filtros.itemCountOperator === "=" ? sql`${itens} = ${quantidade}` : sql`${itens} >= ${quantidade}`);
  }
  // Pedido que começa com 4000 é urgência — a mesma regra que ordena a fila e
  // pinta o selo na linha.
  // Urgente é o que o pedido diz (faixa 4000 do ERP) ou o que o planejamento
  // marcou. Filtrar só pela regra do pedido esconderia justamente as que alguém
  // precisou marcar à mão.
  if (filtros.onlyUrgent) {
    condicoes.push(or(sql`${appointments.purchaseOrder} REGEXP '(^|[^0-9])4000'`, isNotNull(appointments.urgenteMarcadoEm))!);
  }
  if (filtros.preNote === "done") condicoes.push(isNotNull(appointments.preNoteConfirmedAt));
  if (filtros.preNote === "pending") condicoes.push(isNull(appointments.preNoteConfirmedAt));
  const inicio = getSaoPauloDayRange(filtros.dateStart ?? "");
  const fim = getSaoPauloDayRange(filtros.dateEnd ?? "");
  if (inicio) condicoes.push(gte(appointments.scheduledFor, inicio.start));
  if (fim) condicoes.push(lte(appointments.scheduledFor, fim.end));
  // Quando a nota entrou no backlog só existe no histórico: a nota guarda o
  // estado de agora, não o dia em que ele mudou. O EXISTS pergunta por um
  // evento de entrada dentro do período — uma nota que entrou, saiu e voltou
  // casa pela vez que caiu no intervalo, que é o que se está procurando.
  const entradaInicio = getSaoPauloDayRange(filtros.backlogStart ?? "");
  const entradaFim = getSaoPauloDayRange(filtros.backlogEnd ?? "");
  if (entradaInicio || entradaFim) {
    const limites = [
      entradaInicio ? sql`AND h.createdAt >= ${entradaInicio.start}` : sql``,
      entradaFim ? sql`AND h.createdAt <= ${entradaFim.end}` : sql``,
    ];
    condicoes.push(
      sql`EXISTS (SELECT 1 FROM ${appointmentStatusHistory} h WHERE h.appointmentId = ${appointments.id} AND h.nextStatus = 'backlog' ${limites[0]} ${limites[1]})`,
    );
  }
  return condicoes;
}

/**
 * As condições de uma consulta à lista de notas.
 *
 * Devolve `null` quando o filtro de fornecedores está vazio: isso não é "sem
 * condição nenhuma", é "não vê nada". Quem chama precisa tratar os dois casos,
 * e é por isso que o vazio não vem como lista vazia.
 */
function condicoesDaLista(filters: AppointmentFilters) {
  const conditions = [];
  if (filters.supplierId) conditions.push(eq(appointments.supplierId, filters.supplierId));
  if (filters.supplierIds) {
    if (!filters.supplierIds.length) return null;
    conditions.push(inArray(appointments.supplierId, filters.supplierIds));
  }
  if (filters.status) conditions.push(eq(appointments.status, filters.status));
  // O backlog sai no banco, e não na tela: filtrar depois de paginar entregaria
  // páginas de tamanhos diferentes, com buracos onde estavam as notas tiradas.
  else if (filters.excludeBacklog) conditions.push(ne(appointments.status, "backlog"));
  if (filters.source) conditions.push(eq(appointments.source, filters.source));
  else if (filters.excluirServico) conditions.push(ne(appointments.source, "servico"));
  // Várias NFs de uma vez: conferir uma lista é o trabalho de todo dia, e
  // procurar onze números um a um é onde some um.
  const nfsProcuradas = termosDaBusca(filters.invoiceNumber);
  if (nfsProcuradas.length) conditions.push(or(...nfsProcuradas.map(nf => like(appointments.invoiceNumber, `%${nf}%`))));
  if (filters.supplierName) {
    const supplierName = `%${filters.supplierName.trim()}%`;
    conditions.push(or(like(users.name, supplierName), like(appointments.invoiceSupplierName, supplierName)));
  }
  // A busca geral é para quem tem um número na mão e não sabe se ele é da nota
  // ou do pedido — e para quem só lembra do nome do fornecedor. Procura nos
  // três, porque perguntar "em qual campo isso está?" é justamente o que ela
  // evita.
  // Vários números de uma vez: quem confere nota tem uma lista na mão, não um
  // número. Cada termo procura nos mesmos quatro campos, e basta um casar.
  const termos = termosDaBusca(filters.busca);
  if (termos.length) {
    conditions.push(
      or(
        ...termos.flatMap(termo => {
          const procurado = `%${termo}%`;
          return [
            like(users.name, procurado),
            like(appointments.invoiceSupplierName, procurado),
            like(appointments.invoiceNumber, procurado),
            like(appointments.purchaseOrder, procurado),
          ];
        }),
      ),
    );
  }
  // O corte da empresa vale antes de qualquer filtro do usuário: o seletor de
  // destinatário só estreita o que já é dele, nunca alarga.
  const daEmpresa = condicaoDaEmpresa(filters.empresas);
  if (daEmpresa) conditions.push(daEmpresa);
  const cnpjsDestinatario = filters.recipientCnpjs?.map(normalizeCnpj).filter(Boolean) ?? [];
  if (cnpjsDestinatario.length) conditions.push(or(...cnpjsDestinatario.map(cnpj => like(appointments.recipientCnpj, `%${cnpj}%`))));
  else if (filters.recipientCnpj) conditions.push(like(appointments.recipientCnpj, `%${normalizeCnpj(filters.recipientCnpj)}%`));
  if (filters.date) {
    const range = getSaoPauloDayRange(filters.date);
    if (range) conditions.push(gte(appointments.scheduledFor, range.start), lte(appointments.scheduledFor, range.end));
  }
  conditions.push(...condicoesDeBusca(filters));
  return conditions;
}

/**
 * Quantas notas o filtro alcança, contadas no banco.
 *
 * A tela pagina de 25 em 25 e precisa saber quantas páginas existem. Contar o
 * que voltou não serve: o que volta é uma página.
 */
export async function countAppointments(filters: AppointmentFilters = {}) {
  const db = await getDb();
  if (!db) return 0;
  const conditions = condicoesDaLista(filters);
  if (!conditions) return 0;
  const consulta = db.select({ total: count() }).from(appointments).innerJoin(users, eq(appointments.supplierId, users.id));
  const linhas = await (conditions.length ? consulta.where(and(...conditions)) : consulta);
  return Number(linhas[0]?.total ?? 0);
}

/**
 * A lista das notas, sem o que só o detalhamento usa.
 *
 * Os itens de cada nota (invoiceItemsJson) ficaram de fora: eram 39% do peso da
 * resposta, e nenhuma tela de lista mostra item nenhum. Quem abre uma nota
 * busca a nota inteira por id, uma de cada vez.
 */
/**
 * As colunas por onde a lista aceita ser ordenada.
 *
 * Um mapa, e não o nome vindo da tela direto na consulta: assim um campo
 * inventado no endereço não vira ordenação por qualquer coluna da tabela.
 */
const COLUNAS_ORDENAVEIS: Record<string, AnyMySqlColumn | undefined> = {
  fornecedor: appointments.invoiceSupplierName,
  destinatario: appointments.recipientCnpj,
  nota: appointments.invoiceNumber,
  pedido: appointments.purchaseOrder,
  agendamento: appointments.scheduledFor,
  status: appointments.status,
};

export async function listAppointments(filters: AppointmentFilters = {}) {
  const db = await getDb();
  if (!db) return [];

  const conditions = condicoesDaLista(filters);
  // Lista vazia de fornecedores é "não vê nada", não "vê tudo": sem esta saída,
  // o inArray sem valores cairia fora e exporia as notas de todo mundo.
  if (!conditions) return [];

  const query = db
    .select({
      id: appointments.id,
      supplierId: appointments.supplierId,
      supplierName: users.name,
      supplierEmail: users.email,
      // O CNPJ de quem enviou: o relatório promete busca por nome ou CNPJ do
      // fornecedor, e sem esta coluna a segunda metade da promessa era falsa.
      supplierCnpj: users.companyCnpj,
      serviceType: appointments.serviceType,
      scheduledFor: appointments.scheduledFor,
      notes: appointments.notes,
      source: appointments.source,
      urgenteMarcadoEm: appointments.urgenteMarcadoEm,
      urgenteMotivo: appointments.urgenteMotivo,
      preNoteConfirmedAt: appointments.preNoteConfirmedAt,
      preNoteConfirmedBy: appointments.preNoteConfirmedBy,
      xmlUrl: appointments.xmlUrl,
      xmlFileName: appointments.xmlFileName,
      invoiceNumber: appointments.invoiceNumber,
      invoiceAccessKey: appointments.invoiceAccessKey,
      purchaseOrder: appointments.purchaseOrder,
      invoiceSupplierName: appointments.invoiceSupplierName,
      invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
      recipientCnpj: appointments.recipientCnpj,
      invoiceIssuedAt: appointments.invoiceIssuedAt,
      invoiceTotalCents: appointments.invoiceTotalCents,
      invoiceVolumeCount: appointments.invoiceVolumeCount,
      receivedAt: appointments.receivedAt,
      miroNumber: appointments.miroNumber,
      quotationNumber: appointments.quotationNumber,
      memorizedOrder: appointments.memorizedOrder,
      hisEntryDocument: appointments.hisEntryDocument,
      hisExitDocument: appointments.hisExitDocument,
      backlogReasonCode: appointments.backlogReasonCode,
      backlogReason: appointments.backlogReason,
      treatedAt: appointments.treatedAt,
      rejectionReason: appointments.rejectionReason,
      // O Dashboard lê estas duas da mesma lista: sem a marca, a carga que
      // chegou sem agendamento contava como "chegou no dia" (o horário dela é
      // o do registro) e o cartão de sem agendamento ficava em zero.
      rejectionReasonCode: appointments.rejectionReasonCode,
      semAgendamento: appointments.semAgendamento,
      status: appointments.status,
      createdAt: appointments.createdAt,
      updatedAt: appointments.updatedAt,
    })
    .from(appointments)
    .innerJoin(users, eq(appointments.supplierId, users.id));

  const filtered = conditions.length ? query.where(and(...conditions)) : query;
  // Urgente primeiro dentro do mesmo dia: pedido que começa com 4000 é urgência,
  // e quem está montando o dia precisa vê-la antes do resto daquele dia.
  const urgentePrimeiro = sql`CASE WHEN ${appointments.purchaseOrder} REGEXP '(^|[^0-9])4000' THEN 0 ELSE 1 END`;
  // O que ainda vai acontecer é lido do mais próximo para o mais distante — é a
  // fila do dia. O que já aconteceu é lido do mais recente para trás, que é
  // como se procura no histórico.
  // Quando alguém clica no cabeçalho, a ordem é a que a pessoa pediu — e aí a
  // urgência não entra na frente: ela ajuda a montar o dia, mas atrapalha quem
  // está procurando "a maior nota" ou "o último fornecedor da lista".
  const coluna = COLUNAS_ORDENAVEIS[filters.ordenarPor ?? ""];
  const ordenada = coluna
    ? filtered.orderBy(filters.ordem === "desc" ? desc(coluna) : asc(coluna))
    : filters.futuroPrimeiro
      ? filtered.orderBy(sql`DATE(${appointments.scheduledFor}) ASC`, urgentePrimeiro, asc(appointments.scheduledFor))
      : filtered.orderBy(sql`DATE(${appointments.scheduledFor}) DESC`, urgentePrimeiro, desc(appointments.scheduledFor));
  return filters.limit ? ordenada.limit(filters.limit).offset(filters.offset ?? 0) : ordenada;
}

/**
 * Quantas notas existem em cada situação, contadas no banco.
 *
 * A tela do operador contava no navegador, e para isso baixava a tabela inteira
 * só para saber que existem 3.738 concluídas. Um GROUP BY responde o mesmo em
 * alguns bytes.
 */
/**
 * Quantas notas existem em cada situação, contadas no banco.
 *
 * Lê os mesmos filtros da lista — menos o status, que é justamente o que se
 * agrupa. Sem isso, a bolinha da aba respondia "quantas existem no total"
 * enquanto a tabela logo abaixo mostrava "quantas casam com o filtro": dois
 * números na mesma tela, medindo coisas diferentes, sem nada dizendo isso.
 */
export async function countAppointmentsByStatus(filters: AppointmentFilters = {}) {
  const db = await getDb();
  if (!db) return {} as Record<string, number>;
  // O status sai do filtro (é o que agrupa) e o backlog volta para a contagem:
  // ele tem aba própria, e ela também mostra o seu número.
  const conditions = condicoesDaLista({ ...filters, status: undefined, excludeBacklog: false });
  if (!conditions) return {} as Record<string, number>;
  const consulta = db.select({ status: appointments.status, total: count() }).from(appointments).innerJoin(users, eq(appointments.supplierId, users.id));
  const linhas = await (conditions.length ? consulta.where(and(...conditions)) : consulta).groupBy(appointments.status);
  const porStatus: Record<string, number> = {};
  for (const linha of linhas) porStatus[linha.status] = Number(linha.total);

  // Nota agendada cuja hora já passou e que ninguém recebeu: é o caminhão que
  // não chegou. A tela pisca a aba quando este número não é zero.
  const atraso = [...conditions, eq(appointments.status, "scheduled"), lt(appointments.scheduledFor, new Date())];
  const atrasadas = await db.select({ total: count() }).from(appointments).innerJoin(users, eq(appointments.supplierId, users.id)).where(and(...atraso));
  porStatus.atrasadas = Number(atrasadas[0]?.total ?? 0);
  return porStatus;
}

export async function getAppointmentById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(appointments).where(eq(appointments.id, id)).limit(1);
  return result[0];
}

export async function deleteAppointmentById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.delete(appointments).where(eq(appointments.id, id));
}

/**
 * Apagar uma nota deixando escrito o que foi embora com ela.
 *
 * A exclusão é em cascata: vai a nota, o histórico, a conversa com o
 * fornecedor, as notas internas e as sugestões. Depois dela não há como
 * responder nem o que existia ali — e a pergunta aparece dias depois, quando
 * alguém procura a nota e não acha. O resumo é gravado antes, e é o que
 * permite achar a nota certa no backup para trazê-la de volta.
 */
export async function apagarNotaRegistrando(appointmentId: number, adminId: number) {
  return apagarCopiaDaNota(appointmentId, adminId, "nota-excluida");
}

export async function listAppointmentHistory(appointmentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: appointmentStatusHistory.id,
      previousStatus: appointmentStatusHistory.previousStatus,
      nextStatus: appointmentStatusHistory.nextStatus,
      createdAt: appointmentStatusHistory.createdAt,
      handledBy: appointmentStatusHistory.handledBy,
      handlerName: users.name,
      handlerEmail: users.email,
      eventNote: appointmentStatusHistory.eventNote,
      previousScheduledFor: appointmentStatusHistory.previousScheduledFor,
      nextScheduledFor: appointmentStatusHistory.nextScheduledFor,
    })
    .from(appointmentStatusHistory)
    .leftJoin(users, eq(appointmentStatusHistory.handledBy, users.id))
    .where(eq(appointmentStatusHistory.appointmentId, appointmentId))
    .orderBy(appointmentStatusHistory.createdAt, appointmentStatusHistory.id);
}

/**
 * Quais datas confirmadas cada nota deixou passar em branco.
 *
 * O cadastro guarda só a data que vale agora: remarcar escreve por cima, e a
 * terça perdida deixa de existir para quem olha a nota. O histórico guarda as
 * duas pontas de cada troca, e é dali que a qualificação tira o que o
 * fornecedor combinou e não cumpriu.
 *
 * Devolve as datas, e não a contagem, porque o painel é por período: a falta
 * pertence ao mês do dia que ficou vazio, e não ao mês em que alguém remarcou.
 *
 * Traz todas as trocas de uma vez, e não uma consulta por nota: o painel
 * qualifica o mês inteiro, e seriam centenas de idas ao banco para montar um
 * card.
 */
export async function datasFuradasPorNota(): Promise<Map<number, Date[]>> {
  const db = await getDb();
  const furadas = new Map<number, Date[]>();
  if (!db) return furadas;
  const trocas = await db
    .select({
      appointmentId: appointmentStatusHistory.appointmentId,
      statusAnterior: appointmentStatusHistory.previousStatus,
      dataAnterior: appointmentStatusHistory.previousScheduledFor,
      dataNova: appointmentStatusHistory.nextScheduledFor,
      trocadaEm: appointmentStatusHistory.createdAt,
    })
    .from(appointmentStatusHistory)
    .where(and(eq(appointmentStatusHistory.previousStatus, "scheduled"), isNotNull(appointmentStatusHistory.previousScheduledFor), isNotNull(appointmentStatusHistory.nextScheduledFor)));
  for (const troca of trocas) {
    if (!furouOCompromisso(troca) || !troca.dataAnterior) continue;
    const jaTem = furadas.get(troca.appointmentId);
    if (jaTem) jaTem.push(troca.dataAnterior);
    else furadas.set(troca.appointmentId, [troca.dataAnterior]);
  }
  return furadas;
}

/**
 * De quem é o arquivo guardado nesta chave do bucket.
 *
 * O download dos anexos precisa saber de quem é a nota antes de entregar o
 * arquivo. A busca é pela chave exata — e não por um "começa com" —, porque o
 * que vale é o arquivo daquela nota, e não qualquer um que se pareça com ele.
 */
export async function notaPelaChaveDoArquivo(chave: string) {
  const db = await getDb();
  if (!db) return null;
  const [linha] = await db
    .select({ id: appointments.id, supplierId: appointments.supplierId, recipientCnpj: appointments.recipientCnpj })
    .from(appointments)
    // Uma coluna só: o documento da nota de serviço é guardado no mesmo campo
    // do XML do fornecedor, e os dois chegam aqui pelo mesmo caminho.
    .where(eq(appointments.xmlStorageKey, chave))
    .limit(1);
  return linha ?? null;
}

export async function listAppointmentMessages(appointmentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ id: appointmentMessages.id, appointmentId: appointmentMessages.appointmentId, senderId: appointmentMessages.senderId, senderName: users.name, senderRole: users.role, body: appointmentMessages.body, apagadaEm: appointmentMessages.apagadaEm, editadaEm: appointmentMessages.editadaEm, createdAt: appointmentMessages.createdAt })
    .from(appointmentMessages)
    .innerJoin(users, eq(appointmentMessages.senderId, users.id))
    .where(eq(appointmentMessages.appointmentId, appointmentId))
    .orderBy(appointmentMessages.createdAt, appointmentMessages.id);
}

/** A mensagem, só o que decide quem pode apagá-la. */
export async function mensagemPeloId(messageId: number) {
  const db = await getDb();
  if (!db) return null;
  const [linha] = await db
    .select({ id: appointmentMessages.id, appointmentId: appointmentMessages.appointmentId, senderId: appointmentMessages.senderId, body: appointmentMessages.body, apagadaEm: appointmentMessages.apagadaEm })
    .from(appointmentMessages)
    .where(eq(appointmentMessages.id, messageId))
    .limit(1);
  return linha ?? null;
}

/**
 * Apagar uma mensagem da conversa.
 *
 * O texto é zerado aqui, e não escondido na consulta: apagar que deixa o texto
 * no banco não é apagar, e quem pediu para excluir não tem como saber disso.
 *
 * A linha continua, com a marca de quem apagou e quando. A conversa é o
 * registro entre a casa e o fornecedor — um trecho que some sem rastro
 * reescreve o que o outro lado já leu.
 */
export async function editarMensagem(input: { messageId: number; textoAnterior: string; body: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    // A versão antiga é guardada antes de a nova entrar: se a ordem fosse a
    // outra, uma falha no meio deixaria a mensagem trocada e sem o histórico.
    await tx.insert(appointmentMessageVersions).values({ messageId: input.messageId, body: input.textoAnterior });
    await tx.update(appointmentMessages).set({ body: input.body, editadaEm: new Date() }).where(eq(appointmentMessages.id, input.messageId));
  });
}

/** O que a mensagem já disse, da versão mais antiga para a mais nova. */
export async function versoesDaMensagem(messageId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ id: appointmentMessageVersions.id, body: appointmentMessageVersions.body, trocadaEm: appointmentMessageVersions.trocadaEm })
    .from(appointmentMessageVersions)
    .where(eq(appointmentMessageVersions.messageId, messageId))
    .orderBy(appointmentMessageVersions.trocadaEm, appointmentMessageVersions.id);
}

export async function apagarMensagem(input: { messageId: number; userId: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    // As versões antigas vão junto. Apagar a mensagem e deixar no histórico o
    // texto que ela tinha antes de uma edição seria apagar pela metade — e a
    // metade que fica é justamente a que a pessoa quis tirar da frente.
    await tx.delete(appointmentMessageVersions).where(eq(appointmentMessageVersions.messageId, input.messageId));
    await tx
      .update(appointmentMessages)
      .set({ body: "", apagadaEm: new Date(), apagadaPor: input.userId })
      .where(eq(appointmentMessages.id, input.messageId));
  });
}

export async function createAppointmentMessage(input: { appointmentId: number; senderId: number; body: string; senderIsOperator: boolean }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  // Quem escreve não precisa de leitura: a própria mensagem nunca é "não lida"
  // para quem a enviou (ver naoLidaPara).
  const result = await db.insert(appointmentMessages).values({ appointmentId: input.appointmentId, senderId: input.senderId, body: input.body });
  return Number(result[0].insertId);
}

/**
 * Uma mensagem é "não lida" para uma pessoa quando é de outra casa, não foi
 * apagada, e chegou depois da última vez que essa pessoa abriu a conversa.
 *
 * A "outra casa" é o que separa os dois lados: para a mesa, é o fornecedor
 * quem escreve; para o fornecedor, é a mesa. Quem escreve nunca vê o próprio
 * texto como novidade.
 */
function naoLidaPara(input: { userId: number; isOperator: boolean }) {
  const deOutraCasa = input.isOperator ? eq(users.role, "supplier") : ne(appointmentMessages.senderId, input.userId);
  // Mensagem com número maior que a última lida: chegou depois da leitura.
  return and(
    deOutraCasa,
    isNull(appointmentMessages.apagadaEm),
    or(isNull(appointmentMessageReads.lastReadMessageId), gt(appointmentMessages.id, appointmentMessageReads.lastReadMessageId)),
  );
}

/**
 * Até qual mensagem a nota está, neste instante: o maior número de mensagem dela.
 * Marcar como lido é guardar esse número, para esta pessoa.
 */
async function ultimaMensagemDaNota(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, appointmentId: number) {
  const [linha] = await db
    .select({ ultima: sql<number>`coalesce(max(${appointmentMessages.id}), 0)`.mapWith(Number) })
    .from(appointmentMessages)
    .where(eq(appointmentMessages.appointmentId, appointmentId));
  return linha?.ultima ?? 0;
}

/** A leitura desta pessoa, por nota. Sem linha, nada foi lido ainda. */
function juntarLeituraDe(userId: number) {
  return and(eq(appointmentMessageReads.appointmentId, appointmentMessages.appointmentId), eq(appointmentMessageReads.userId, userId));
}

/**
 * Abrir a conversa é ler. A marca é desta pessoa: o que ela leu não some para
 * os colegas, que continuam vendo a mensagem como nova até abrirem também.
 */
export async function markAppointmentMessagesRead(input: { appointmentId: number; userId: number }) {
  const db = await getDb();
  if (!db) return;
  const ultima = await ultimaMensagemDaNota(db, input.appointmentId);
  await db
    .insert(appointmentMessageReads)
    .values({ userId: input.userId, appointmentId: input.appointmentId, lastReadMessageId: ultima })
    .onDuplicateKeyUpdate({ set: { lastReadMessageId: ultima } });
}

export async function listUnreadAppointmentMessages(input: { userId: number; isOperator: boolean; empresas?: EscopoDeEmpresas }) {
  const db = await getDb();
  if (!db) return [];
  // O sino da mesa só toca por nota da empresa dela: a mensagem de um
  // fornecedor da LLT não pode aparecer no sino de quem atende a Amil.
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  const scope = input.isOperator ? (daEmpresa ? [daEmpresa] : []) : [eq(appointments.supplierId, input.userId)];
  return db
    .select({ id: appointmentMessages.id, appointmentId: appointmentMessages.appointmentId, invoiceNumber: appointments.invoiceNumber, serviceType: appointments.serviceType, senderName: users.name, body: appointmentMessages.body, createdAt: appointmentMessages.createdAt })
    .from(appointmentMessages)
    .innerJoin(appointments, eq(appointmentMessages.appointmentId, appointments.id))
    .innerJoin(users, eq(appointmentMessages.senderId, users.id))
    .leftJoin(appointmentMessageReads, juntarLeituraDe(input.userId))
    .where(and(naoLidaPara(input), ...scope))
    .orderBy(desc(appointmentMessages.createdAt))
    .limit(8);
}

/**
 * As notas de um período, para o calendário.
 *
 * Traz a nota inteira menos os itens: quem abre um dia no calendário quer
 * abrir a nota ali mesmo, e voltar ao banco por cada uma seria uma consulta
 * por clique. Os itens continuam de fora, que é o único campo pesado.
 */
const COLUNAS_DA_NOTA_NO_CALENDARIO = {
      id: appointments.id,
      supplierId: appointments.supplierId,
      supplierName: users.name,
      supplierEmail: users.email,
      supplierCnpj: users.companyCnpj,
      serviceType: appointments.serviceType,
      scheduledFor: appointments.scheduledFor,
      notes: appointments.notes,
      source: appointments.source,
      urgenteMarcadoEm: appointments.urgenteMarcadoEm,
      urgenteMotivo: appointments.urgenteMotivo,
      preNoteConfirmedAt: appointments.preNoteConfirmedAt,
      preNoteConfirmedBy: appointments.preNoteConfirmedBy,
      xmlUrl: appointments.xmlUrl,
      xmlFileName: appointments.xmlFileName,
      invoiceNumber: appointments.invoiceNumber,
      invoiceAccessKey: appointments.invoiceAccessKey,
      purchaseOrder: appointments.purchaseOrder,
      invoiceSupplierName: appointments.invoiceSupplierName,
      invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
      recipientCnpj: appointments.recipientCnpj,
      invoiceIssuedAt: appointments.invoiceIssuedAt,
      invoiceTotalCents: appointments.invoiceTotalCents,
      invoiceVolumeCount: appointments.invoiceVolumeCount,
      receivedAt: appointments.receivedAt,
      miroNumber: appointments.miroNumber,
      quotationNumber: appointments.quotationNumber,
      memorizedOrder: appointments.memorizedOrder,
      hisEntryDocument: appointments.hisEntryDocument,
      hisExitDocument: appointments.hisExitDocument,
      backlogReasonCode: appointments.backlogReasonCode,
      backlogReason: appointments.backlogReason,
      treatedAt: appointments.treatedAt,
      rejectionReason: appointments.rejectionReason,
      status: appointments.status,
      createdAt: appointments.createdAt,
      updatedAt: appointments.updatedAt,
} as const;

async function listAppointmentsBetween(start: Date, end: Date, status?: AppointmentStatus[], empresas?: EscopoDeEmpresas) {
  const db = await getDb();
  if (!db) return [];
  if (status && !status.length) return [];
  const daEmpresa = condicaoDaEmpresa(empresas);
  return db
    .select(COLUNAS_DA_NOTA_NO_CALENDARIO)
    .from(appointments)
    .innerJoin(users, eq(appointments.supplierId, users.id))
    .where(and(gte(appointments.scheduledFor, start), lte(appointments.scheduledFor, end), ...(status ? [inArray(appointments.status, status)] : []), ...(daEmpresa ? [daEmpresa] : [])))
    .orderBy(appointments.scheduledFor);
}

/**
 * As entregas já marcadas num dia, para o cálculo dos horários livres.
 *
 * Só as agendadas ocupam a doca. A nota pendente tem `scheduledFor` preenchido
 * com a data de emissão enquanto ninguém marcou nada — contá-la lotaria a
 * agenda com horários que não existem.
 */
export async function entregasMarcadasNoDia(dateKey: string) {
  const db = await getDb();
  if (!db) return [];
  const range = getSaoPauloDayRange(dateKey);
  if (!range) return [];
  return db
    .select({
      appointmentId: appointments.id,
      quando: appointments.scheduledFor,
      supplierId: appointments.supplierId,
      fornecedor: appointments.invoiceSupplierName,
      nomeDaConta: users.name,
      invoiceNumber: appointments.invoiceNumber,
      // Para o nome de quem ocupa o horário só aparecer a quem atende a mesma
      // empresa: o horário ocupado vale para todos, o nome não.
      recipientCnpj: appointments.recipientCnpj,
    })
    .from(appointments)
    .innerJoin(users, eq(appointments.supplierId, users.id))
    .where(and(
      gte(appointments.scheduledFor, range.start),
      lte(appointments.scheduledFor, range.end),
      eq(appointments.status, "scheduled"),
    ))
    .orderBy(appointments.scheduledFor);
}

/** As mesmas notas, buscadas por id — para o calendário completar o mês. */
async function listAppointmentsByIds(ids: number[], status?: AppointmentStatus[], empresas?: EscopoDeEmpresas) {
  const db = await getDb();
  if (!db || !ids.length) return [];
  if (status && !status.length) return [];
  const daEmpresa = condicaoDaEmpresa(empresas);
  return db
    .select(COLUNAS_DA_NOTA_NO_CALENDARIO)
    .from(appointments)
    .innerJoin(users, eq(appointments.supplierId, users.id))
    .where(and(inArray(appointments.id, ids), ...(status ? [inArray(appointments.status, status)] : []), ...(daEmpresa ? [daEmpresa] : [])))
    .orderBy(appointments.scheduledFor);
}

/** Os status que o calendário mostra: o que ainda vai chegar. */
const STATUS_DO_CALENDARIO: AppointmentStatus[] = ["pending", "scheduled"];

/**
 * As notas do calendário, cada uma no dia em que a operação a espera.
 *
 * A nota pendente com data proposta é o caso que obrigava esta função a
 * existir. O quadro a colocava no `scheduledFor` — a data que o fornecedor
 * pediu quando mandou a nota — enquanto a lista já mostrava a data proposta
 * pelo planejamento. A mesma nota aparecia em dois dias diferentes conforme a
 * tela, e sumia do mês da proposta. Aqui a data que vale é decidida uma vez,
 * pela mesma regra de prioridade da janela de agendamento, e é ela que filtra
 * o mês e escolhe a célula.
 */
export async function listCalendarAppointments(start: Date, end: Date, empresas?: EscopoDeEmpresas) {
  const sugestoes = await sugestoesPendentesPorNota();
  // Duas buscas porque a proposta pode estar num mês e o `scheduledFor` em
  // outro: uma traz quem está marcado no período, a outra quem foi proposto
  // para ele.
  const [porData, porProposta] = await Promise.all([
    listAppointmentsBetween(start, end, STATUS_DO_CALENDARIO, empresas),
    listAppointmentsByIds(propostasNoPeriodo(sugestoes, start, end), STATUS_DO_CALENDARIO, empresas),
  ]);
  return notasDoCalendario([...porData, ...porProposta], sugestoes, start, end);
}

export async function createAppointmentSuggestion(input: {
  appointmentId: number;
  supplierId: number;
  suggestedFor: Date;
  notes?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(appointmentSuggestions).values({ ...input, notes: input.notes || null, status: "pending" });
  return getSuggestionById(Number(result[0].insertId));
}

export async function getSuggestionById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(appointmentSuggestions).where(eq(appointmentSuggestions.id, id)).limit(1);
  return result[0];
}

/**
 * A data sugerida de cada nota que ainda espera resposta.
 *
 * A lista dizia "Aguardando confirmação" tanto para a nota que ninguém tocou
 * quanto para a que já tem data proposta esperando o Operador — e a diferença
 * entre as duas é justamente o que faz alguém abrir a nota ou não. Uma
 * consulta só para a tela inteira: por nota seriam vinte e cinco.
 *
 * Quando a mesma nota tem mais de uma sugestão em aberto, vale a do
 * planejamento — e, entre as do mesmo lado, a mais nova. A escolha é feita
 * aqui, e não no banco, porque é a mesma regra que a janela de agendamento
 * aplica: escrita duas vezes, ela divergiria no dia em que mudasse.
 */
/** As sugestões em aberto no dia, para o horário de um fornecedor não cair em cima de outro. */
export async function sugestoesPendentesNoDia(dateKey: string) {
  const db = await getDb();
  if (!db) return [];
  const range = getSaoPauloDayRange(dateKey);
  if (!range) return [];
  return db
    .select({
      supplierId: appointmentSuggestions.supplierId,
      suggestedFor: appointmentSuggestions.suggestedFor,
      recipientCnpj: appointments.recipientCnpj,
    })
    .from(appointmentSuggestions)
    .innerJoin(appointments, eq(appointmentSuggestions.appointmentId, appointments.id))
    .where(and(
      eq(appointmentSuggestions.status, "pending"),
      gte(appointmentSuggestions.suggestedFor, range.start),
      lte(appointmentSuggestions.suggestedFor, range.end),
    ));
}

export async function sugestoesPendentesPorNota(empresas?: EscopoDeEmpresas) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(empresas);
  const linhas = await db
    .select({
      appointmentId: appointmentSuggestions.appointmentId,
      suggestedFor: appointmentSuggestions.suggestedFor,
      createdAt: appointmentSuggestions.createdAt,
      createdByRole: users.role,
    })
    .from(appointmentSuggestions)
    .innerJoin(users, eq(appointmentSuggestions.supplierId, users.id))
    .innerJoin(appointments, eq(appointmentSuggestions.appointmentId, appointments.id))
    .where(and(eq(appointmentSuggestions.status, "pending"), ...(daEmpresa ? [daEmpresa] : [])));

  type SugestaoEmAberto = { appointmentId: number; suggestedFor: Date; createdAt: Date; createdByRole: string };
  const porNota = new Map<number, SugestaoEmAberto[]>();
  for (const linha of linhas as SugestaoEmAberto[]) {
    const lista = porNota.get(linha.appointmentId);
    if (lista) lista.push(linha);
    else porNota.set(linha.appointmentId, [linha]);
  }
  return Array.from(porNota.entries()).flatMap(([appointmentId, lista]) => {
    const escolhida = sugestaoPrioritaria<SugestaoEmAberto>(lista);
    if (!escolhida) return [];
    return [{ appointmentId, suggestedFor: escolhida.suggestedFor, doPlanejamento: ehDoPlanejamento(escolhida) }];
  });
}

export async function listAppointmentSuggestions(filters: { appointmentId?: number; supplierId?: number; supplierIds?: number[]; status?: SuggestionStatus; empresas?: EscopoDeEmpresas } = {}) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [];
  const daEmpresa = condicaoDaEmpresa(filters.empresas);
  if (daEmpresa) conditions.push(daEmpresa);
  if (filters.appointmentId) conditions.push(eq(appointmentSuggestions.appointmentId, filters.appointmentId));
  if (filters.supplierId) conditions.push(eq(appointmentSuggestions.supplierId, filters.supplierId));
  // Same rule as the appointment list: an empty scope means nothing, not everything.
  if (filters.supplierIds) {
    if (!filters.supplierIds.length) return [];
    conditions.push(inArray(appointmentSuggestions.supplierId, filters.supplierIds));
  }
  if (filters.status) conditions.push(eq(appointmentSuggestions.status, filters.status));
  const query = db
    .select({
      id: appointmentSuggestions.id,
      appointmentId: appointmentSuggestions.appointmentId,
      suggestedFor: appointmentSuggestions.suggestedFor,
      notes: appointmentSuggestions.notes,
      status: appointmentSuggestions.status,
      createdAt: appointmentSuggestions.createdAt,
      supplierName: users.name,
      supplierEmail: users.email,
      // `supplierId` guarda quem escreveu a sugestão, e agora nem sempre é um
      // fornecedor: o planejador também propõe datas. O perfil vai junto para
      // que a tela do Operador diga de quem veio o pedido.
      createdByRole: users.role,
      serviceType: appointments.serviceType,
      appointmentStatus: appointments.status,
    })
    .from(appointmentSuggestions)
    .innerJoin(appointments, eq(appointmentSuggestions.appointmentId, appointments.id))
    .innerJoin(users, eq(appointmentSuggestions.supplierId, users.id));
  const filtered = conditions.length ? query.where(and(...conditions)) : query;
  return filtered.orderBy(desc(appointmentSuggestions.createdAt));
}

export async function acceptAppointmentSuggestion(input: { suggestionId: number; appointmentStatus: AppointmentStatus; handledBy: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const suggestion = await getSuggestionById(input.suggestionId);
  if (!suggestion) return undefined;
  await db.transaction(async tx => {
    await tx.update(appointmentSuggestions).set({ status: "accepted", handledBy: input.handledBy, respondedAt: new Date() }).where(eq(appointmentSuggestions.id, input.suggestionId));
    await tx.update(appointments).set({ scheduledFor: suggestion.suggestedFor, status: "scheduled", handledBy: input.handledBy, updatedAt: new Date() }).where(eq(appointments.id, suggestion.appointmentId));
    await tx.insert(appointmentStatusHistory).values({ appointmentId: suggestion.appointmentId, previousStatus: input.appointmentStatus, nextStatus: "scheduled", handledBy: input.handledBy });
  });
  return getAppointmentById(suggestion.appointmentId);
}

export async function createAppointment(input: {
  supplierId: number;
  serviceType: string;
  scheduledFor: Date;
  notes?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.transaction(async tx => {
    const inserted = await tx.insert(appointments).values({
      ...input,
      notes: input.notes || null,
      status: "pending",
    });
    const appointmentId = Number(inserted[0].insertId);
    await tx.insert(appointmentStatusHistory).values({
      appointmentId,
      previousStatus: null,
      nextStatus: "pending",
      handledBy: null,
    });
    return appointmentId;
  });
  return getAppointmentById(result);
}

export async function createManualXmlAppointment(input: {
  supplierId: number;
  xmlStorageKey: string;
  xmlUrl: string;
  xmlFileName: string;
  invoiceNumber: string | null;
  invoiceAccessKey: string | null;
  purchaseOrder: string | null;
  invoiceSupplierName: string | null;
  invoiceSupplierCnpj: string | null;
  recipientCnpj: string | null;
  invoiceIssuedAt: Date | null;
  serviceDescription: string | null;
  invoiceTotalCents: number | null;
  invoiceItemsJson: string | null;
  invoiceVolumeCount: number | null;
  suggestedFor?: Date;
  suggestionNotes?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const result = await db.transaction(async tx => {
    const serviceType = input.serviceDescription || (input.invoiceNumber ? `Nota fiscal ${input.invoiceNumber}` : "Nota fiscal XML");
    const inserted = await tx.insert(appointments).values({
      supplierId: input.supplierId,
      serviceType: serviceType.slice(0, 80),
      scheduledFor: input.invoiceIssuedAt ?? new Date(),
      notes: "Agendamento manual gerado exclusivamente pelo XML da nota fiscal.",
      source: "manual_xml",
      xmlStorageKey: input.xmlStorageKey,
      xmlUrl: input.xmlUrl,
      xmlFileName: input.xmlFileName,
      invoiceNumber: input.invoiceNumber,
      invoiceAccessKey: input.invoiceAccessKey,
      purchaseOrder: input.purchaseOrder,
      invoiceSupplierName: input.invoiceSupplierName,
      invoiceSupplierCnpj: input.invoiceSupplierCnpj,
      recipientCnpj: input.recipientCnpj,
      invoiceIssuedAt: input.invoiceIssuedAt,
      invoiceTotalCents: input.invoiceTotalCents,
      invoiceItemsJson: input.invoiceItemsJson,
      invoiceVolumeCount: input.invoiceVolumeCount,
      status: "pending",
    });
    const appointmentId = Number(inserted[0].insertId);
    await tx.insert(appointmentStatusHistory).values({
      appointmentId,
      previousStatus: null,
      nextStatus: "pending",
      handledBy: null,
    });
    if (input.suggestedFor) {
      await tx.insert(appointmentSuggestions).values({
        appointmentId,
        supplierId: input.supplierId,
        suggestedFor: input.suggestedFor,
        notes: input.suggestionNotes?.trim() || null,
        status: "pending",
      });
    }
    return appointmentId;
  });
  return getAppointmentById(result);
}

export async function updateAppointmentStatus(input: {
  appointmentId: number;
  previousStatus: AppointmentStatus;
  status: Exclude<AppointmentStatus, "pending">;
  handledBy: number;
  rejectionReason?: string;
  eventNote?: string;
  /** Lançamento no SAP, informado ao concluir. */
  miroNumber?: string;
  /** Categoria do motivo, quando a nota vai para o backlog. */
  backlogReasonCode?: string;
  /** Categoria do motivo, quando a nota é recusada. É por ela que se conta. */
  rejectionReasonCode?: string;
  /** Descrição do que houve. Sem o rótulo do motivo: ele já vem no código. */
  backlogReason?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const receivedAt = getReceiptTimestampForStatus(input.status);
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        status: input.status,
        handledBy: input.handledBy,
        updatedAt: new Date(),
        ...(receivedAt ? { receivedAt } : {}),
        ...(input.status === "rejected"
          ? {
              rejectionReason: input.rejectionReason?.trim() || "Motivo não informado",
              // Uma recusa nova apaga o código da anterior: a nota resgatada e
              // recusada de novo foi recusada por outra coisa.
              rejectionReasonCode: input.rejectionReasonCode ?? null,
            }
          : {}),
        ...(input.miroNumber ? { miroNumber: input.miroNumber } : {}),
        // O motivo acompanha a nota até a tratativa; um backlog novo apaga o
        // motivo do backlog anterior, que já não descreve esta ida.
        ...(input.status === "backlog"
          ? { backlogReasonCode: input.backlogReasonCode ?? null, backlogReason: input.backlogReason?.slice(0, 500) ?? null }
          : {}),
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.previousStatus,
      nextStatus: input.status,
      handledBy: input.handledBy,
      eventNote: input.eventNote ?? null,
    });
  });
  return getAppointmentById(input.appointmentId);
}

/**
 * Devolve uma nota concluída ao começo da fila.
 *
 * É correção de erro humano: alguém concluiu a nota errada, ou lançou um MIRO
 * que não era dela. Voltar para "pendente" desfaz tudo o que a conclusão
 * afirmou — o recebimento, o MIRO e a pré-nota —, porque deixar qualquer um
 * deles seria a nota dizer que foi lançada no SAP enquanto espera agendamento.
 * O que ela tinha fica escrito no histórico, que é o que sobra para auditar.
 */
export async function reabrirComoPendente(input: {
  appointmentId: number;
  previousStatus: AppointmentStatus;
  handledBy: number;
  eventNote: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        status: "pending",
        receivedAt: null,
        miroNumber: null,
        preNoteConfirmedAt: null,
        preNoteConfirmedBy: null,
        handledBy: input.handledBy,
        updatedAt: new Date(),
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.previousStatus,
      nextStatus: "pending",
      handledBy: input.handledBy,
      eventNote: input.eventNote,
    });
  });
  return getAppointmentById(input.appointmentId);
}

/**
 * Devolve uma nota concluída ao backlog, para o planejamento retomar.
 *
 * É diferente de "voltar para pendente": ali a nota recomeça o caminho inteiro,
 * aqui ela volta para a mesa de quem trata divergência. Serve para a nota que
 * foi fechada antes da hora — o MIRO lançado não resolvia o que estava errado,
 * ou a divergência voltou depois de fechada.
 *
 * O que a conclusão afirmou cai junto: o MIRO, a data de tratativa e quem
 * tratou. Deixar o MIRO numa nota em backlog é dizer que ela está lançada no
 * SAP e travada ao mesmo tempo, e aí ninguém sabe mais qual das duas é verdade.
 * O recebimento fica, porque a carga chegou mesmo — isso não se desfaz.
 *
 * O motivo é obrigatório: é o que o planejador lê para saber o que fazer com
 * ela, e sem isso a nota chega lá como um problema sem enunciado.
 */
export async function devolverParaBacklog(input: {
  appointmentId: number;
  previousStatus: AppointmentStatus;
  handledBy: number;
  backlogReasonCode: string;
  backlogReason: string | null;
  eventNote: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        status: "backlog",
        backlogReasonCode: input.backlogReasonCode,
        backlogReason: input.backlogReason?.slice(0, 500) ?? null,
        miroNumber: null,
        treatedAt: null,
        treatedById: null,
        handledBy: input.handledBy,
        updatedAt: new Date(),
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.previousStatus,
      nextStatus: "backlog",
      handledBy: input.handledBy,
      eventNote: input.eventNote,
    });
  });
  return getAppointmentById(input.appointmentId);
}

/**
 * Corrige o motivo de uma nota que já está em backlog.
 *
 * O motivo é escolhido numa lista fechada, e numa lista de catorze itens muito
 * parecidos entre si — "Divergência de quantidade" e "Divergência de quantidade
 * nota x pedido" ficam uma embaixo da outra — errar o clique é questão de
 * tempo. Sem conserto, o erro vira número errado no fim do mês, porque é por
 * esse código que se conta quantas notas travaram por cada coisa.
 *
 * A nota não se move: ela estava em backlog e continua em backlog. O que muda é
 * o enunciado do problema — e a troca fica escrita no histórico, com o motivo
 * velho e o novo, porque uma correção que não deixa rastro é indistinguível de
 * alguém reescrevendo o passado.
 */
/**
 * As idas ao backlog que o histórico da nota guarda, da mais nova para a mais
 * velha — só o texto, que é onde o motivo do Agiliza ficou escrito.
 *
 * O campo de motivo da nota é um só e vale para a última ida; quem manda a nota
 * ao backlog de novo escreve por cima. O histórico não é sobrescrito, e por
 * isso é dele que dá para recuperar o que o sistema de origem tinha dito.
 */
export async function linhasDeBacklogNoHistorico(appointmentId: number) {
  const db = await getDb();
  if (!db) return [];
  const linhas = await db
    .select({ eventNote: appointmentStatusHistory.eventNote })
    .from(appointmentStatusHistory)
    .where(and(eq(appointmentStatusHistory.appointmentId, appointmentId), eq(appointmentStatusHistory.nextStatus, "backlog")))
    .orderBy(desc(appointmentStatusHistory.createdAt), desc(appointmentStatusHistory.id));
  return linhas.map(linha => linha.eventNote);
}

export async function corrigirMotivoDoBacklog(input: {
  appointmentId: number;
  handledBy: number;
  backlogReasonCode: string;
  backlogReason: string | null;
  eventNote: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        backlogReasonCode: input.backlogReasonCode,
        backlogReason: input.backlogReason?.slice(0, 500) ?? null,
        handledBy: input.handledBy,
        updatedAt: new Date(),
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: "backlog",
      nextStatus: "backlog",
      handledBy: input.handledBy,
      eventNote: input.eventNote,
    });
  });
  return getAppointmentById(input.appointmentId);
}

export async function returnAppointmentForRescheduling(input: {
  appointmentId: number;
  previousStatus: "received" | "completed";
  previousScheduledFor: Date;
  handledBy: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        status: "scheduled",
        receivedAt: null,
        preNoteConfirmedAt: null,
        preNoteConfirmedBy: null,
        handledBy: input.handledBy,
        updatedAt: new Date(),
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.previousStatus,
      nextStatus: "scheduled",
      handledBy: input.handledBy,
      eventNote: "Status corrigido pelo administrador. Nota retornada para novo agendamento.",
      previousScheduledFor: input.previousScheduledFor,
      nextScheduledFor: input.previousScheduledFor,
    });
  });
  return getAppointmentById(input.appointmentId);
}

export async function confirmAppointmentPreNote(input: { appointmentId: number; status: AppointmentStatus; operatorId: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx.update(appointments).set({ preNoteConfirmedAt: new Date(), preNoteConfirmedBy: input.operatorId, updatedAt: new Date() }).where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({ appointmentId: input.appointmentId, previousStatus: input.status, nextStatus: input.status, handledBy: input.operatorId, eventNote: "Pré-nota confirmada pelo operador." });
  });
  return getAppointmentById(input.appointmentId);
}

/**
 * Desfaz a confirmação de pré-nota.
 *
 * O ícone fica ao lado dos outros na linha e é clicado sem querer; até aqui,
 * quem errava ficava com a marca para sempre, porque só existia o caminho de
 * ida. Marca que não se tira obriga a pessoa a conviver com a informação
 * errada — e informação errada na tela é pior do que marca nenhuma.
 *
 * O campo volta a ficar vazio, mas o histórico guarda as duas ações: quem
 * marcou e quem desmarcou. Desfazer não é apagar o rastro.
 */
export async function desfazerPreNotaDoAgendamento(input: { appointmentId: number; status: AppointmentStatus; operatorId: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx.update(appointments).set({ preNoteConfirmedAt: null, preNoteConfirmedBy: null, updatedAt: new Date() }).where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({ appointmentId: input.appointmentId, previousStatus: input.status, nextStatus: input.status, handledBy: input.operatorId, eventNote: "Confirmação de pré-nota desfeita pelo operador." });
  });
  return getAppointmentById(input.appointmentId);
}

export async function scheduleAppointment(input: { appointmentId: number; previousStatus: AppointmentStatus; previousScheduledFor: Date; scheduledFor: Date; handledBy: number; rescheduled: boolean; acceptedSuggestionId?: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    // Agendar é o ato que torna a data um compromisso: a marca de "sem
    // agendamento" sai aqui, e não antes.
    await tx.update(appointments).set({ status: "scheduled", scheduledFor: input.scheduledFor, semAgendamento: false, handledBy: input.handledBy, updatedAt: new Date() }).where(eq(appointments.id, input.appointmentId));
    if (input.acceptedSuggestionId) {
      await tx.update(appointmentSuggestions).set({ status: "accepted", handledBy: input.handledBy, respondedAt: new Date() }).where(eq(appointmentSuggestions.id, input.acceptedSuggestionId));
    }
    await tx.insert(appointmentStatusHistory).values({ appointmentId: input.appointmentId, previousStatus: input.previousStatus, nextStatus: "scheduled", handledBy: input.handledBy, eventNote: input.rescheduled ? "Agendamento reagendado pelo operador." : "Agendamento confirmado pelo operador.", previousScheduledFor: input.previousScheduledFor, nextScheduledFor: input.scheduledFor });
  });
  return getAppointmentById(input.appointmentId);
}

export async function rescueAppointment(input: { appointmentId: number; handledBy: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.transaction(async tx => {
    await tx.update(appointments).set({ status: "pending", rejectionReason: null, handledBy: input.handledBy, updatedAt: new Date() }).where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({ appointmentId: input.appointmentId, previousStatus: "rejected", nextStatus: "pending", handledBy: input.handledBy, eventNote: "Item resgatado para novo tratamento." });
  });
  return getAppointmentById(input.appointmentId);
}

export async function listSupplierActiveAppointments(supplierId: number) {
  const db = await getDb();
  if (!db) return [];
  // O número da nota junto: a tela que mostra esta lista identificava cada
  // linha pelo serviceType, que numa nota de XML é a descrição inteira do
  // produto — um parágrafo por linha, na largura de uma coluna.
  return db
    .select({ id: appointments.id, invoiceNumber: appointments.invoiceNumber, serviceType: appointments.serviceType, scheduledFor: appointments.scheduledFor, status: appointments.status })
    .from(appointments)
    .where(and(eq(appointments.supplierId, supplierId), or(eq(appointments.status, "scheduled"), eq(appointments.status, "received"))))
    .orderBy(appointments.scheduledFor);
}

export async function createUnscheduledReceipt(input: {
  operatorId: number;
  xmlStorageKey: string;
  xmlUrl: string;
  xmlFileName: string;
  invoiceNumber: string | null;
  invoiceAccessKey: string | null;
  purchaseOrder: string | null;
  invoiceSupplierName: string | null;
  invoiceSupplierCnpj: string | null;
  recipientCnpj: string | null;
  invoiceIssuedAt: Date | null;
  serviceDescription: string | null;
  invoiceTotalCents: number | null;
  invoiceItemsJson: string | null;
  invoiceVolumeCount: number | null;
  /**
   * Em que fila a nota entra.
   *
   * São duas situações diferentes que entravam pela mesma porta: a carga que
   * já chegou e foi conferida, e a nota que veio antes do caminhão e ainda
   * precisa de data. Gravar as duas como recebida dizia que a mercadoria
   * entrou quando ninguém tinha olhado nada; gravar as duas como pendente
   * obrigaria a receber de novo o que já está na doca. Quem sabe qual é o caso
   * é quem está registrando, e agora ele diz.
   */
  situacao: "recebida" | "pendente";
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const registeredAt = getUnscheduledReceiptRegisteredAt();
  const jaRecebida = input.situacao === "recebida";
  const result = await db.transaction(async tx => {
    const serviceType = input.serviceDescription || (input.invoiceNumber ? `Recebimento NF ${input.invoiceNumber}` : "Recebimento avulso");
    const inserted = await tx.insert(appointments).values({
      supplierId: input.operatorId,
      serviceType: serviceType.slice(0, 80),
      scheduledFor: registeredAt,
      // O horário acima é o do clique, não um combinado: a coluna não aceita
      // vazio e alguma data precisa ir. A marca é o que impede o relatório de
      // afirmar que esta carga tinha hora marcada.
      semAgendamento: true,
      // A data de recebimento só existe quando houve recebimento. Preenchê-la
      // na nota que ainda espera agendamento faria o relatório contar como
      // recebida uma carga que ninguém viu.
      receivedAt: jaRecebida ? registeredAt : null,
      notes: jaRecebida
        ? "Recebimento registrado sem agendamento prévio, a partir do XML da nota fiscal."
        : "Nota registrada a partir do XML, antes do agendamento. Aguarda data e a confirmação de quem receber a carga.",
      source: "manual_xml",
      xmlStorageKey: input.xmlStorageKey,
      xmlUrl: input.xmlUrl,
      xmlFileName: input.xmlFileName,
      invoiceNumber: input.invoiceNumber,
      invoiceAccessKey: input.invoiceAccessKey,
      purchaseOrder: input.purchaseOrder,
      invoiceSupplierName: input.invoiceSupplierName,
      invoiceSupplierCnpj: input.invoiceSupplierCnpj,
      recipientCnpj: input.recipientCnpj,
      invoiceIssuedAt: input.invoiceIssuedAt,
      invoiceTotalCents: input.invoiceTotalCents,
      invoiceItemsJson: input.invoiceItemsJson,
      invoiceVolumeCount: input.invoiceVolumeCount,
      status: jaRecebida ? "received" : "pending",
      handledBy: input.operatorId,
    });
    const appointmentId = Number(inserted[0].insertId);
    await tx.insert(appointmentStatusHistory).values({
      appointmentId,
      previousStatus: null,
      nextStatus: jaRecebida ? "received" : "pending",
      handledBy: input.operatorId,
      eventNote: jaRecebida
        ? "Recebimento registrado sem agendamento prévio."
        : "Nota registrada a partir do XML, antes do agendamento.",
    });
    return appointmentId;
  });
  return getAppointmentById(result);
}

export async function createPasswordResetToken(input: {
  userId: number;
  tokenHash: string;
  expiresAt: Date;
}) {
  const db = await getDb();
  if (!db) return;
  // Any earlier link for this user stops working the moment a new one is asked
  // for, so a forwarded or intercepted older e-mail is worthless.
  await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, input.userId));
  await db.insert(passwordResetTokens).values({
    userId: input.userId,
    tokenHash: input.tokenHash,
    expiresAt: input.expiresAt,
  });
}

export async function getPasswordResetToken(tokenHash: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, tokenHash))
    .limit(1);
  return rows[0];
}

export async function consumePasswordResetToken(input: {
  tokenId: number;
  userId: number;
  passwordHash: string;
}) {
  const db = await getDb();
  if (!db) return;
  await db.transaction(async tx => {
    await tx
      .update(users)
      .set({ passwordHash: input.passwordHash })
      .where(eq(users.id, input.userId));
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, input.tokenId));
  });
}

export async function updateUserPassword(input: { userId: number; passwordHash: string }) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ passwordHash: input.passwordHash })
    .where(eq(users.id, input.userId));
}

export async function listApprovedCompanyUserIds(companyKey: string) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.companyCnpj, companyKey),
        eq(users.role, "supplier"),
        eq(users.accessStatus, "approved")
      )
    );
  return rows.map(row => row.id);
}

export async function listPendingAccessRequests() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      companyName: users.companyName,
      companyCnpj: users.companyCnpj,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.accessStatus, "pending"))
    .orderBy(desc(users.createdAt));
}

export async function setUserAccessStatus(input: { userId: number; accessStatus: UserAccessStatus }) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(users)
    .set({ accessStatus: input.accessStatus })
    .where(eq(users.id, input.userId));
}

/* ------------------------------------------------------------------ *
 * Portaria: chegada de caminhões, decisão de entrada e fluxo de pátio *
 * ------------------------------------------------------------------ */

type AttendanceFilters = {
  status?: AttendanceStatus;
  statuses?: AttendanceStatus[];
  serviceType?: AttendanceServiceType;
};

export async function listAttendances(filters: AttendanceFilters = {}) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [
    filters.status ? eq(attendances.status, filters.status) : undefined,
    filters.statuses?.length ? inArray(attendances.status, filters.statuses) : undefined,
    filters.serviceType ? eq(attendances.serviceType, filters.serviceType) : undefined,
  ].filter(Boolean);

  return db
    .select()
    .from(attendances)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(attendances.arrivalAt));
}

/**
 * Tudo que chegou ao portão em um dia, do que ainda espera ao que já saiu.
 * É o registro que a Portaria e a operação de agendamentos consultam depois —
 * a fila de trabalho esvazia, este histórico não.
 *
 * O dia é o de São Paulo, não o do relógio do servidor: hospedado em UTC, o
 * "hoje" viraria às 21h no Brasil e o turno da noite desapareceria do registro
 * bem quando o porteiro ainda está trabalhando.
 */
export async function listAttendancesByDay(dateKey: string) {
  const db = await getDb();
  if (!db) return [];
  const range = getSaoPauloDayRange(dateKey);
  if (!range) return [];

  return db
    .select()
    .from(attendances)
    .where(and(gte(attendances.arrivalAt, range.start), lte(attendances.arrivalAt, range.end)))
    .orderBy(desc(attendances.arrivalAt));
}

export async function getAttendanceById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(attendances).where(eq(attendances.id, id)).limit(1);
  return result[0] ?? null;
}

export async function listAttendanceEvents(attendanceId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: attendanceEvents.id,
      eventType: attendanceEvents.eventType,
      description: attendanceEvents.description,
      createdAt: attendanceEvents.createdAt,
      performedByName: users.name,
      performedByRole: users.role,
    })
    .from(attendanceEvents)
    .leftJoin(users, eq(users.id, attendanceEvents.performedById))
    .where(eq(attendanceEvents.attendanceId, attendanceId))
    .orderBy(desc(attendanceEvents.createdAt));
}

/**
 * A protocol has to be readable over the radio and unique across gates, so it
 * pairs the arrival date with a short random tail rather than the row id, which
 * only exists after the insert.
 */
const PROTOCOL_ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I e O

function createAttendanceProtocol() {
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, "0"))
    .join("")
    .slice(2);
  // O sufixo sorteia direto do alfabeto: passar nanoid por toUpperCase
  // juntaria "a" e "A" no mesmo símbolo e jogaria fora metade da entropia.
  const suffix = customAlphabet(PROTOCOL_ALPHABET, 8)();
  return `PRT-${day}-${suffix}`;
}

async function recordAttendanceEvent(input: {
  attendanceId: number;
  eventType: AttendanceEventType;
  description?: string;
  performedById: number;
}) {
  const db = await getDb();
  if (!db) return;
  await db.insert(attendanceEvents).values(input);
}

export async function createAttendance(input: {
  driverName: string;
  driverDocument?: string;
  invoiceNumbers?: string[];
  licensePlate: string;
  supplierName?: string | null;
  serviceType: AttendanceServiceType;
  classification: AttendanceClassification;
  classificationDetail: AttendanceClassificationDetail;
  notes?: string;
  createdById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const { invoiceNumbers, ...columns } = input;
  const [result] = await db.insert(attendances).values({
    ...columns,
    licensePlate: input.licensePlate.toUpperCase().replace(/\s/g, ""),
    driverDocument: input.driverDocument?.trim() || null,
    notes: input.notes?.trim() || null,
    invoiceNumbersJson: invoiceNumbers?.length ? JSON.stringify(invoiceNumbers) : null,
    protocol: createAttendanceProtocol(),
  });
  const attendanceId = Number((result as { insertId?: number }).insertId);
  if (!attendanceId) throw new Error("Não foi possível registrar a chegada.");

  const invoiceSummary = invoiceNumbers?.length ? ` Nota(s): ${invoiceNumbers.join(", ")}.` : "";
  await recordAttendanceEvent({
    attendanceId,
    eventType: "chegada_registrada",
    description: `Chegada registrada na Portaria e enviada para a Operação decidir o ${input.serviceType}.${invoiceSummary}`,
    performedById: input.createdById,
  });
  return getAttendanceById(attendanceId);
}

export async function decideAttendanceEntry(input: {
  attendanceId: number;
  decision: "aprovar" | "recusar";
  refusalReason?: string;
  decisionById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const approved = input.decision === "aprovar";

  await db
    .update(attendances)
    .set({
      status: approved ? "aprovado" : "recusado",
      decisionAt: new Date(),
      decisionById: input.decisionById,
      refusalReason: approved ? null : input.refusalReason?.trim() ?? null,
    })
    .where(eq(attendances.id, input.attendanceId));

  await recordAttendanceEvent({
    attendanceId: input.attendanceId,
    eventType: approved ? "entrada_aprovada" : "entrada_recusada",
    description: approved
      ? "Recebimento aceito pela Operação."
      : `Recebimento recusado pela Operação. Motivo: ${input.refusalReason?.trim()}`,
    performedById: input.decisionById,
  });
  return getAttendanceById(input.attendanceId);
}

export async function executeAttendanceAction(input: {
  attendanceId: number;
  action: "iniciar" | "liberar" | "concluir";
  operatedById: number;
  /** Doca de destino, informada pela Portaria ao abrir a entrada. Opcional. */
  dockNumber?: number | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const now = new Date();
  const steps = {
    iniciar: {
      status: "em_atendimento" as const,
      eventType: "atendimento_iniciado" as const,
      // A doca vai na descrição do evento porque é assim que o histórico
      // responde depois para onde aquele caminhão foi mandado.
      description: input.dockNumber
        ? `Entrada liberada pela Portaria para a doca ${input.dockNumber}.`
        : "Entrada liberada pela Portaria, sem doca definida.",
      patch: input.dockNumber ? { enteredAt: now, dockNumber: input.dockNumber } : { enteredAt: now },
    },
    liberar: {
      status: "liberado" as const,
      eventType: "liberacao_registrada" as const,
      description: "Liberação registrada pela Operação.",
      patch: { releasedAt: now },
    },
    concluir: {
      status: "concluido" as const,
      eventType: "atendimento_concluido" as const,
      description: "Atendimento concluído pela Operação.",
      patch: { concludedAt: now },
    },
  };
  const step = steps[input.action];

  await db
    .update(attendances)
    .set({ status: step.status, operatedById: input.operatedById, ...step.patch })
    .where(eq(attendances.id, input.attendanceId));
  await recordAttendanceEvent({
    attendanceId: input.attendanceId,
    eventType: step.eventType,
    description: step.description,
    performedById: input.operatedById,
  });
  return getAttendanceById(input.attendanceId);
}

/** Contas internas cujo perfil de pátio o administrador pode reatribuir. */
export async function listStaffUsers() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      empresasOperadas: users.empresasOperadas,
      accessStatus: users.accessStatus,
      lastSignedIn: users.lastSignedIn,
      situacao: users.situacao,
      vistoEm: users.vistoEm,
      saiuEm: users.saiuEm,
    })
    .from(users)
    .where(ne(users.role, "supplier"))
    .orderBy(desc(users.lastSignedIn));
}

/**
 * As contas de fornecedor, que são a outra metade de quem entra no portal.
 *
 * Ficam separadas da equipe interna porque o que se faz com elas é outro: um
 * fornecedor não muda de perfil — ele é fornecedor —, o que se decide é se
 * entra ou não, e por qual CNPJ ele enxerga as notas.
 */
/**
 * A razão social de um CNPJ que o portal já conhece.
 *
 * Duas fontes, nesta ordem: uma conta de fornecedor já cadastrada com esse CNPJ
 * e, se não houver, o nome que veio nas notas dele — o acervo tem 132
 * fornecedores que nunca criaram login, e são justamente os que vão se
 * cadastrar. Só o nome sai daqui: é dado público da Receita, e nada além disso
 * ajudaria quem estivesse pescando.
 */
export async function razaoSocialConhecida(cnpj: string): Promise<string | null> {
  const db = await getDb();
  const digitos = normalizeCnpj(cnpj);
  if (!db || digitos.length !== 14) return null;

  const daConta = await db
    .select({ nome: users.companyName })
    .from(users)
    .where(and(eq(users.companyCnpj, digitos), isNotNull(users.companyName)))
    .limit(1);
  if (daConta[0]?.nome) return daConta[0].nome;

  const daNota = await db
    .select({ nome: appointments.invoiceSupplierName })
    .from(appointments)
    .where(and(eq(appointments.invoiceSupplierCnpj, digitos), isNotNull(appointments.invoiceSupplierName)))
    .orderBy(desc(appointments.createdAt))
    .limit(1);
  return daNota[0]?.nome ?? null;
}

export async function listSupplierAccounts() {
  const db = await getDb();
  if (!db) return [];
  // Para quais empresas cada conta já entregou, lido das próprias notas. Não é
  // um cadastro a manter: o fornecedor que entrega para a Amil e para a RVD é um
  // login só, e o que diz isso é o destinatário de cada nota dele.
  const destinos = await db
    .select({ supplierId: appointments.supplierId, recipientCnpj: appointments.recipientCnpj })
    .from(appointments)
    .groupBy(appointments.supplierId, appointments.recipientCnpj);
  const empresasPorConta = new Map<number, Set<CodigoDaEmpresa>>();
  for (const destino of destinos) {
    const conjunto = empresasPorConta.get(destino.supplierId) ?? new Set<CodigoDaEmpresa>();
    conjunto.add(empresaDoCnpj(destino.recipientCnpj));
    empresasPorConta.set(destino.supplierId, conjunto);
  }
  const contas = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailsDeAviso: users.emailsDeAviso,
      companyName: users.companyName,
      companyCnpj: users.companyCnpj,
      companyId: users.companyId,
      accessStatus: users.accessStatus,
      lastSignedIn: users.lastSignedIn,
      createdAt: users.createdAt,
      situacao: users.situacao,
      vistoEm: users.vistoEm,
      saiuEm: users.saiuEm,
    })
    .from(users)
    .where(eq(users.role, "supplier"))
    .orderBy(desc(users.lastSignedIn));
  return contas.map(conta => ({
    ...conta,
    // Na ordem do cadastro, para a mesma combinação aparecer sempre igual.
    empresas: EMPRESAS.map(empresa => empresa.codigo).filter(codigo => empresasPorConta.get(conta.id)?.has(codigo)),
  }));
}

/**
 * Uma linha no registro do sistema.
 *
 * O mesmo lugar onde já ficam o backup que falhou e a nota repetida apagada:
 * acontecimentos raros que ninguém vê acontecer e que alguém vai precisar
 * reconstituir depois.
 */
export async function registrarAvisoDoSistema(kind: string, detail: string) {
  const db = await getDb();
  if (!db) return;
  await db.insert(systemAlerts).values({ kind, sentAt: new Date(), detail: detail.slice(0, 500) });
}

export async function setUserRole(input: { userId: number; role: UserRole }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ role: input.role }).where(eq(users.id, input.userId));
}

/** A chave já foi buscada neste dia? Buscar de novo a mesma chave não conta no limite. */
export async function chaveJaBuscadaNoDia(chave: string, dia: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [linha] = await db.select({ id: buscasPelaChave.id }).from(buscasPelaChave).where(and(eq(buscasPelaChave.chave, chave), eq(buscasPelaChave.dia, dia))).limit(1);
  return Boolean(linha);
}

/** Quantas chaves diferentes foram buscadas neste dia, no sistema inteiro. */
export async function buscasPelaChaveNoDia(dia: string): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const [linha] = await db.select({ total: count() }).from(buscasPelaChave).where(eq(buscasPelaChave.dia, dia));
  return Number(linha?.total ?? 0);
}

/** Anota a busca da chave no dia. A mesma chave no mesmo dia fica uma linha só. */
export async function registrarBuscaPelaChave(input: { chave: string; dia: string; userId: number }) {
  const db = await getDb();
  if (!db) return;
  await db.insert(buscasPelaChave).values(input).onDuplicateKeyUpdate({ set: { chave: input.chave } });
}

export async function setUltimaNovidadeVista(input: { userId: number; novidadeId: string }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ ultimaNovidadeVista: input.novidadeId }).where(eq(users.id, input.userId));
}

export async function setUserEmailsDeAviso(input: { userId: number; emailsDeAviso: string | null }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ emailsDeAviso: input.emailsDeAviso }).where(eq(users.id, input.userId));
}

export async function setUserEmail(input: { userId: number; email: string }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ email: input.email }).where(eq(users.id, input.userId));
}

export async function setUserEmpresas(input: { userId: number; empresas: readonly string[] }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ empresasOperadas: gravarEmpresas(input.empresas) }).where(eq(users.id, input.userId));
}

/**
 * Quantos administradores ainda conseguem entrar. É o número que impede o
 * sistema de ficar sem dono: bloquear ou rebaixar o último administrador
 * fecharia a porta por fora, e a única volta seria mexer direto no banco.
 */
export async function countActiveAdmins(exceptUserId?: number) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.accessStatus, "approved")));
  return rows.filter(row => row.id !== exceptUserId).length;
}

export async function updateUserName(input: { userId: number; name: string }) {
  const db = await getDb();
  if (!db) return;
  await db.update(users).set({ name: input.name }).where(eq(users.id, input.userId));
}

/**
 * Remove um protocolo do portão. Os eventos do histórico saem junto, por
 * cascade — o registro não sobrevive ao atendimento que o originou.
 */
export async function deleteAttendanceById(id: number) {
  const db = await getDb();
  if (!db) return;
  await db.delete(attendances).where(eq(attendances.id, id));
}

/**
 * O histórico do portão por período. As bordas são as do dia de São Paulo, e
 * não as do relógio do servidor: um caminhão que chegou às 22h pertence ao dia
 * em que o porteiro o registrou.
 */
export async function listAttendancesInRange(fromDateKey: string, toDateKey: string) {
  const db = await getDb();
  if (!db) return [];
  const from = getSaoPauloDayRange(fromDateKey);
  const to = getSaoPauloDayRange(toDateKey);
  // Uma data inválida não pode virar um período aberto que devolve o banco
  // inteiro: sem as duas bordas, não há consulta.
  if (!from || !to) return [];
  return db
    .select()
    .from(attendances)
    .where(and(gte(attendances.arrivalAt, from.start), lte(attendances.arrivalAt, to.end)))
    .orderBy(desc(attendances.arrivalAt));
}

/**
 * Fecha um backlog com a tratativa feita no SAP e no HIS.
 *
 * A nota sai para "concluída" pelo mesmo caminho de sempre — com registro no
 * histórico —, e o que foi feito fica gravado na própria nota. Sem isso, o
 * backlog sumia da tela sem deixar rastro de como foi resolvido.
 */
export async function treatBacklogAppointment(input: {
  appointmentId: number;
  previousStatus: AppointmentStatus;
  handledBy: number;
  eventNote: string;
  miroNumber: string;
  quotationNumber: string | null;
  memorizedOrder: string | null;
  hisEntryDocument: string | null;
  hisExitDocument: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const agora = new Date();
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set({
        status: "completed",
        miroNumber: input.miroNumber,
        quotationNumber: input.quotationNumber,
        memorizedOrder: input.memorizedOrder,
        hisEntryDocument: input.hisEntryDocument,
        hisExitDocument: input.hisExitDocument,
        treatedAt: agora,
        treatedById: input.handledBy,
        handledBy: input.handledBy,
        updatedAt: agora,
      })
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.previousStatus,
      nextStatus: "completed",
      handledBy: input.handledBy,
      eventNote: input.eventNote,
    });
  });
  return getAppointmentById(input.appointmentId);
}

export async function listAppointmentInternalNotes(appointmentId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: appointmentInternalNotes.id,
      body: appointmentInternalNotes.body,
      createdAt: appointmentInternalNotes.createdAt,
      authorName: users.name,
      authorEmail: users.email,
    })
    .from(appointmentInternalNotes)
    .leftJoin(users, eq(appointmentInternalNotes.authorId, users.id))
    .where(eq(appointmentInternalNotes.appointmentId, appointmentId))
    .orderBy(appointmentInternalNotes.createdAt);
}

/**
 * As últimas falas da conversa das notas que estão no backlog.
 *
 * A tratativa acontece por escrito na própria nota, e quem trata não fica com a
 * tela do backlog aberta o dia inteiro — a resposta ficava lá esperando ser
 * descoberta. Isto é o que o sino do planejamento lê.
 *
 * O que a pessoa mesma escreveu fica de fora: aviso da própria fala é ruído.
 */
/**
 * Quantas observações cada nota tem, e quantas ainda não foram lidas.
 *
 * Espelha a contagem do chat do fornecedor, e pela mesma razão: o ícone da
 * conversa era igual na nota com dez recados e na nota sem nenhum, então quem
 * cuida da tratativa abria uma por uma para descobrir onde havia resposta.
 *
 * Não lida é a que outra pessoa escreveu depois da última vez que esta abriu a
 * conversa. A própria observação nunca é novidade para quem a escreveu.
 */
export async function contarTratativasPorNota(input: { userId: number; empresas?: EscopoDeEmpresas }) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  return db
    .select({
      appointmentId: appointmentInternalNotes.appointmentId,
      total: count(),
      naoLidas: sql<number>`sum(case when ${appointmentInternalNotes.authorId} <> ${input.userId} and (${appointmentInternalNoteReads.lastReadAt} is null or ${appointmentInternalNotes.createdAt} > ${appointmentInternalNoteReads.lastReadAt}) then 1 else 0 end)`.mapWith(Number),
    })
    .from(appointmentInternalNotes)
    .innerJoin(appointments, eq(appointments.id, appointmentInternalNotes.appointmentId))
    .leftJoin(
      appointmentInternalNoteReads,
      and(
        eq(appointmentInternalNoteReads.appointmentId, appointmentInternalNotes.appointmentId),
        eq(appointmentInternalNoteReads.userId, input.userId),
      ),
    )
    .where(daEmpresa)
    .groupBy(appointmentInternalNotes.appointmentId);
}

export async function conversasRecentesDoBacklog(input: { exceptoAutorId: number; limite?: number; empresas?: EscopoDeEmpresas }) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  return db
    .select({
      id: appointmentInternalNotes.id,
      appointmentId: appointmentInternalNotes.appointmentId,
      body: appointmentInternalNotes.body,
      createdAt: appointmentInternalNotes.createdAt,
      authorName: users.name,
      invoiceNumber: appointments.invoiceNumber,
      recipientCnpj: appointments.recipientCnpj,
    })
    .from(appointmentInternalNotes)
    .innerJoin(appointments, eq(appointments.id, appointmentInternalNotes.appointmentId))
    .leftJoin(users, eq(users.id, appointmentInternalNotes.authorId))
    .leftJoin(
      appointmentInternalNoteReads,
      and(
        eq(appointmentInternalNoteReads.appointmentId, appointmentInternalNotes.appointmentId),
        eq(appointmentInternalNoteReads.userId, input.exceptoAutorId),
      ),
    )
    .where(
      and(
        eq(appointments.status, "backlog"),
        ...(daEmpresa ? [daEmpresa] : []),
        ne(appointmentInternalNotes.authorId, input.exceptoAutorId),
        // Some do sino o que a pessoa já leu. Sem isto o aviso ficava para
        // sempre: clicar levava até a conversa e o número continuava lá.
        or(isNull(appointmentInternalNoteReads.lastReadAt), gt(appointmentInternalNotes.createdAt, appointmentInternalNoteReads.lastReadAt)),
      ),
    )
    .orderBy(desc(appointmentInternalNotes.createdAt))
    .limit(input.limite ?? 10);
}

/**
 * Marca a conversa de uma nota como lida por quem abriu.
 *
 * Abrir a conversa é a leitura — não existe um segundo gesto que signifique
 * "li" melhor do que esse. A marca é por pessoa: o que um leu continua novo
 * para os outros.
 */
export async function marcarConversaDaTratativaLida(input: { userId: number; appointmentId: number }) {
  const db = await getDb();
  if (!db) return;
  const agora = new Date();
  await db
    .insert(appointmentInternalNoteReads)
    .values({ userId: input.userId, appointmentId: input.appointmentId, lastReadAt: agora })
    .onDuplicateKeyUpdate({ set: { lastReadAt: agora } });
}

/**
 * Limpar o sino: dar por visto tudo o que está nele agora.
 *
 * Trinta e dois avisos de backlog que não somem nunca deixam de ser aviso e
 * viram papel de parede — e aí o de hoje passa despercebido no meio dos de
 * semana passada. Quem limpa está dizendo "li todos", e é isso que o botão
 * grava.
 *
 * Os três tipos de aviso guardam "já vi" em lugares diferentes, porque são
 * coisas diferentes: a conversa com o fornecedor marca a mensagem; a conversa
 * da tratativa marca o par pessoa-e-nota; o backlog não marcava nada, e agora
 * guarda na conta até quando aquela pessoa já viu.
 *
 * O que NÃO é limpo: pedido de liberação do portão. Aquilo não é aviso de algo
 * que aconteceu — é caminhão parado esperando alguém decidir, e sumir da tela
 * não faz o caminhão ir embora.
 */
export async function limparAvisos(input: { userId: number; isOperator: boolean; trataBacklog: boolean; empresas?: EscopoDeEmpresas }) {
  const db = await getDb();
  if (!db) return;
  const agora = new Date();
  // As notas das empresas que esta pessoa atende. A leitura da mesa é uma só,
  // compartilhada por todos os operadores: quem limpa os avisos da RVD não pode
  // dar por lida a mensagem da Amil, que o operador dela ainda não viu.
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  const notasDaEmpresa = daEmpresa ? db.select({ id: appointments.id }).from(appointments).where(daEmpresa) : null;

  // As mensagens das notas, que são as do sino: só as que esta pessoa ainda
  // não leu, e só das notas da empresa dela. Limpar é ler, e a leitura é dela.
  const daEmpresaDasMensagens = condicaoDaEmpresa(input.empresas);
  const escopoDasMensagens = input.isOperator
    ? (daEmpresaDasMensagens ? [daEmpresaDasMensagens] : [])
    : [eq(appointments.supplierId, input.userId)];
  const naoLidas = await db
    .selectDistinct({ appointmentId: appointmentMessages.appointmentId })
    .from(appointmentMessages)
    .innerJoin(appointments, eq(appointmentMessages.appointmentId, appointments.id))
    .innerJoin(users, eq(appointmentMessages.senderId, users.id))
    .leftJoin(appointmentMessageReads, juntarLeituraDe(input.userId))
    .where(and(naoLidaPara(input), ...escopoDasMensagens));
  if (naoLidas.length) {
    const ultimas = await db
      .select({ appointmentId: appointmentMessages.appointmentId, ultima: sql<number>`max(${appointmentMessages.id})`.mapWith(Number) })
      .from(appointmentMessages)
      .where(inArray(appointmentMessages.appointmentId, naoLidas.map(linha => linha.appointmentId)))
      .groupBy(appointmentMessages.appointmentId);
    await db
      .insert(appointmentMessageReads)
      .values(ultimas.map(linha => ({ userId: input.userId, appointmentId: linha.appointmentId, lastReadMessageId: linha.ultima })))
      .onDuplicateKeyUpdate({ set: { lastReadMessageId: sql`values(${appointmentMessageReads.lastReadMessageId})` } });
  }

  if (!input.trataBacklog && !input.isOperator) return;

  // A conversa da tratativa: uma linha por nota que tem fala não lida. Só o
  // balcão escreve e lê essa tabela.
  if (input.isOperator) {
    const comFalaNova = await db
      .selectDistinct({ appointmentId: appointmentInternalNotes.appointmentId })
      .from(appointmentInternalNotes)
      .leftJoin(
        appointmentInternalNoteReads,
        and(
          eq(appointmentInternalNoteReads.appointmentId, appointmentInternalNotes.appointmentId),
          eq(appointmentInternalNoteReads.userId, input.userId),
        ),
      )
      .where(
        and(
          ne(appointmentInternalNotes.authorId, input.userId),
          ...(notasDaEmpresa ? [inArray(appointmentInternalNotes.appointmentId, notasDaEmpresa)] : []),
          or(isNull(appointmentInternalNoteReads.lastReadAt), gt(appointmentInternalNotes.createdAt, appointmentInternalNoteReads.lastReadAt)),
        ),
      );
    if (comFalaNova.length) {
      await db
        .insert(appointmentInternalNoteReads)
        .values(comFalaNova.map(linha => ({ userId: input.userId, appointmentId: linha.appointmentId, lastReadAt: agora })))
        .onDuplicateKeyUpdate({ set: { lastReadAt: agora } });
    }
  }

  // O backlog: uma data só, na conta de quem limpou.
  if (input.trataBacklog) await db.update(users).set({ avisosDoBacklogVistosEm: agora }).where(eq(users.id, input.userId));
}

export async function createAppointmentInternalNote(input: { appointmentId: number; authorId: number; body: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(appointmentInternalNotes).values(input);
  return Number(result[0].insertId);
}

/**
 * Uma linha por nota que já passou pelo backlog.
 *
 * As datas de entrada e de saída não existem em coluna nenhuma: são deduzidas
 * do histórico de status, que é onde toda mudança fica registrada. Quando uma
 * nota entra em backlog mais de uma vez, vale a última passagem — é a que
 * responde "e essa nota, como está?".
 */
/**
 * As últimas notas que caíram no backlog, para o aviso do planejamento.
 *
 * O menu já mostrava quantas notas estão lá, e um número que sobe de 11 para 12
 * não conta a novidade: quem trata precisa saber qual nota chegou e por quê,
 * sem abrir a tela. O peso é o motivo de a consulta ser esta e não a fila
 * inteira — a fila tem quinhentas linhas e meio megabyte, e o sino precisa de
 * dez.
 */
export async function ultimasNotasNoBacklog(limite = 10, vistosEm: Date | null = null, empresas: EscopoDeEmpresas = null) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(empresas);
  const linhas = await db
    .select({
      id: appointments.id,
      invoiceNumber: appointments.invoiceNumber,
      invoiceSupplierName: appointments.invoiceSupplierName,
      supplierName: users.name,
      recipientCnpj: appointments.recipientCnpj,
      backlogReasonCode: appointments.backlogReasonCode,
      backlogReason: appointments.backlogReason,
      entrouEm: appointmentStatusHistory.createdAt,
    })
    .from(appointments)
    .innerJoin(users, eq(appointments.supplierId, users.id))
    .innerJoin(appointmentStatusHistory, eq(appointmentStatusHistory.appointmentId, appointments.id))
    .where(and(eq(appointments.status, "backlog"), eq(appointmentStatusHistory.nextStatus, "backlog"), ...(daEmpresa ? [daEmpresa] : []), ...(vistosEm ? [gt(appointmentStatusHistory.createdAt, vistosEm)] : [])))
    .orderBy(desc(appointmentStatusHistory.createdAt))
    .limit(limite * 4);

  // Uma nota que foi e voltou tem mais de uma entrada gravada; vale a última.
  const vistas = new Set<number>();
  const recentes = [];
  for (const linha of linhas) {
    if (vistas.has(linha.id)) continue;
    vistas.add(linha.id);
    recentes.push(linha);
    if (recentes.length === limite) break;
  }
  return recentes;
}

/**
 * As notas recebidas sem agendamento prévio, no período, para o relatório e o
 * dashboard. Só lê o que a consulta precisa: nada de XML nem de histórico.
 */
export async function listarRecebimentosSemAgendamento(input: { empresas?: EscopoDeEmpresas; inicio?: Date; fim?: Date } = {}) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  const noPeriodo = [
    ...(input.inicio ? [gte(appointments.receivedAt, input.inicio)] : []),
    ...(input.fim ? [lte(appointments.receivedAt, input.fim)] : []),
  ];
  return db
    .select({
      id: appointments.id,
      invoiceNumber: appointments.invoiceNumber,
      fornecedor: appointments.invoiceSupplierName,
      recipientCnpj: appointments.recipientCnpj,
      purchaseOrder: appointments.purchaseOrder,
      status: appointments.status,
      receivedAt: appointments.receivedAt,
      invoiceTotalCents: appointments.invoiceTotalCents,
      invoiceVolumeCount: appointments.invoiceVolumeCount,
    })
    .from(appointments)
    .where(and(
      eq(appointments.semAgendamento, true),
      inArray(appointments.status, [...STATUS_RECEBIDOS_SEM_AGENDA]),
      isNotNull(appointments.receivedAt),
      ...(daEmpresa ? [daEmpresa] : []),
      ...noPeriodo,
    ))
    .orderBy(desc(appointments.receivedAt))
    .limit(10_000);
}

export async function listBacklogReportRows(empresas: EscopoDeEmpresas = null) {
  const db = await getDb();
  if (!db) return [];
  const daEmpresa = condicaoDaEmpresa(empresas);

  const eventos = await db
    .select({
      appointmentId: appointmentStatusHistory.appointmentId,
      previousStatus: appointmentStatusHistory.previousStatus,
      nextStatus: appointmentStatusHistory.nextStatus,
      createdAt: appointmentStatusHistory.createdAt,
    })
    .from(appointmentStatusHistory)
    .where(or(eq(appointmentStatusHistory.nextStatus, "backlog"), eq(appointmentStatusHistory.previousStatus, "backlog")))
    .orderBy(appointmentStatusHistory.createdAt);

  const ids = Array.from(new Set(eventos.map(evento => evento.appointmentId)));
  if (!ids.length) return [];

  const [notas, observacoes] = await Promise.all([
    db
      .select({
        id: appointments.id,
        createdAt: appointments.createdAt,
        status: appointments.status,
        invoiceNumber: appointments.invoiceNumber,
        invoiceSupplierName: appointments.invoiceSupplierName,
        // O remetente da nota vem antes do CNPJ do login, que pode ser de quem
        // só opera o portal — ou o zerado das contas de teste.
        invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
        supplierName: users.name,
        supplierCnpj: appointments.invoiceSupplierCnpj,
        loginCnpj: users.companyCnpj,
        // A unidade que recebe e a procedência da nota: o relatório de backlog
        // era o único que não dizia nem para onde a carga ia nem de onde a nota
        // veio, e as duas perguntas aparecem em toda tratativa.
        recipientCnpj: appointments.recipientCnpj,
        source: appointments.source,
        miroNumber: appointments.miroNumber,
        backlogReasonCode: appointments.backlogReasonCode,
        backlogReason: appointments.backlogReason,
      })
      .from(appointments)
      .innerJoin(users, eq(appointments.supplierId, users.id))
      .where(and(inArray(appointments.id, ids), ...(daEmpresa ? [daEmpresa] : []))),
    db
      .select({
        appointmentId: appointmentInternalNotes.appointmentId,
        body: appointmentInternalNotes.body,
        createdAt: appointmentInternalNotes.createdAt,
        authorName: users.name,
      })
      .from(appointmentInternalNotes)
      .leftJoin(users, eq(appointmentInternalNotes.authorId, users.id))
      .where(inArray(appointmentInternalNotes.appointmentId, ids))
      .orderBy(appointmentInternalNotes.createdAt),
  ]);

  return notas.map(nota => {
    const doNota = eventos.filter(evento => evento.appointmentId === nota.id);
    const entradas = doNota.filter(evento => evento.nextStatus === "backlog");
    const ultimaEntrada = entradas.length ? entradas[entradas.length - 1] : null;
    // A saída é a primeira mudança que tira a nota do backlog depois da última
    // entrada. Sem isso, uma nota que foi e voltou mostraria a saída antiga.
    const saida = ultimaEntrada
      ? doNota.find(evento => evento.previousStatus === "backlog" && evento.createdAt >= ultimaEntrada.createdAt) ?? null
      : null;
    return {
      ...nota,
      enteredBacklogAt: ultimaEntrada?.createdAt ?? null,
      leftBacklogAt: saida?.createdAt ?? null,
      comments: observacoes
        .filter(observacao => observacao.appointmentId === nota.id)
        .map(observacao => ({ authorName: observacao.authorName, body: observacao.body, createdAt: observacao.createdAt })),
    };
  });
}

/**
 * Quantas notas existem, por situação.
 *
 * Serve à conferência do administrador: depois de um deploy ou de uma
 * importação, é o número que diz se o que entrou está mesmo lá.
 */
export async function contarAgendamentos() {
  const db = await getDb();
  if (!db) return null;
  const linhas = await db.select({ status: appointments.status, total: count() }).from(appointments).groupBy(appointments.status);
  const porStatus: Record<string, number> = {};
  let total = 0;
  for (const linha of linhas) {
    porStatus[linha.status] = Number(linha.total);
    total += Number(linha.total);
  }
  return { total, porStatus };
}

/**
 * As notas do relatório: só as colunas que ele mostra, já filtradas no banco.
 *
 * A tela baixava a tabela inteira e filtrava no navegador. Com o acervo dentro
 * do sistema isso virou treze megabytes por abertura. Aqui o banco filtra e
 * devolve quinze campos curtos; o total diz quantas ficaram fora do teto.
 */
export async function listReportRows(filtros: {
  /** O começo e o fim do período; a que data ele se aplica vem em `baseDaData`. */
  scheduledStart?: string;
  scheduledEnd?: string;
  baseDaData?: BaseDaData;
  receivedStart?: string;
  receivedEnd?: string;
  status?: AppointmentStatus;
  supplier?: string;
  recipientCnpj?: string;
  /** Uma escolha de grupo vira vários CNPJs; qualquer um deles serve. */
  recipientCnpjs?: string[];
  /** De qual empresa o relatório é. Sem isto é de todas — só o administrador. */
  empresas?: EscopoDeEmpresas;
  limite: number;
}) {
  const db = await getDb();
  if (!db) return { linhas: [], total: 0 };

  const condicoes = [];
  const daEmpresa = condicaoDaEmpresa(filtros.empresas);
  if (daEmpresa) condicoes.push(daEmpresa);
  if (filtros.status) condicoes.push(eq(appointments.status, filtros.status));
  // O período vale sobre a data que a tela escolheu. Era sempre o agendamento,
  // e quem fechava o mês estranhava ver outubro na coluna do último status: a
  // nota agendada no dia 30 foi concluída no dia 1º, e as duas coisas são
  // verdade. Agora a pergunta é explícita.
  const colunaDoPeriodo = {
    agendamento: appointments.scheduledFor,
    recebimento: appointments.receivedAt,
    criacao: appointments.createdAt,
  }[filtros.baseDaData ?? BASE_DA_DATA_PADRAO];
  const inicioDoPeriodo = getSaoPauloDayRange(filtros.scheduledStart ?? "");
  const fimDoPeriodo = getSaoPauloDayRange(filtros.scheduledEnd ?? "");
  if (inicioDoPeriodo) condicoes.push(gte(colunaDoPeriodo, inicioDoPeriodo.start));
  if (fimDoPeriodo) condicoes.push(lte(colunaDoPeriodo, fimDoPeriodo.end));
  // O recebimento continua podendo ser filtrado à parte, por cima do período.
  const inicioRecebimento = getSaoPauloDayRange(filtros.receivedStart ?? "");
  const fimRecebimento = getSaoPauloDayRange(filtros.receivedEnd ?? "");
  if (inicioRecebimento) condicoes.push(gte(appointments.receivedAt, inicioRecebimento.start));
  if (fimRecebimento) condicoes.push(lte(appointments.receivedAt, fimRecebimento.end));
  const cnpjsDoFiltro = filtros.recipientCnpjs?.map(normalizeCnpj).filter(Boolean) ?? [];
  if (cnpjsDoFiltro.length) condicoes.push(or(...cnpjsDoFiltro.map(cnpj => like(appointments.recipientCnpj, `%${cnpj}%`))));
  else if (filtros.recipientCnpj) condicoes.push(like(appointments.recipientCnpj, `%${normalizeCnpj(filtros.recipientCnpj)}%`));
  if (filtros.supplier) {
    // O campo promete "nome ou CNPJ": o texto vai contra os dois nomes, e os
    // dígitos contra os dois CNPJs.
    const texto = `%${filtros.supplier.trim()}%`;
    const digitos = normalizeCnpj(filtros.supplier);
    const alternativas = [like(users.name, texto), like(appointments.invoiceSupplierName, texto)];
    if (digitos) alternativas.push(like(appointments.invoiceSupplierCnpj, `%${digitos}%`), like(users.companyCnpj, `%${digitos}%`));
    condicoes.push(or(...alternativas));
  }

  const onde = condicoes.length ? and(...condicoes) : undefined;
  const colunas = {
    id: appointments.id,
    createdAt: appointments.createdAt,
    // Se aquele horário foi combinado com alguém ou é só o instante do registro.
    semAgendamento: appointments.semAgendamento,
    // Quando o status mudou pela última vez — a coluna "Data do Último Status".
    updatedAt: appointments.updatedAt,
    // Quantas linhas a nota tem. Contado no banco: trazer o JSON dos itens só
    // para medir o tamanho dele custaria 39% do peso da resposta.
    totalDeLinhas: sql<number>`COALESCE(JSON_LENGTH(${appointments.invoiceItemsJson}), 0)`,
    invoiceNumber: appointments.invoiceNumber,
    supplierName: users.name,
    invoiceSupplierName: appointments.invoiceSupplierName,
    invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
    supplierCnpj: users.companyCnpj,
    recipientCnpj: appointments.recipientCnpj,
    purchaseOrder: appointments.purchaseOrder,
    miroNumber: appointments.miroNumber,
    invoiceVolumeCount: appointments.invoiceVolumeCount,
    invoiceTotalCents: appointments.invoiceTotalCents,
    serviceType: appointments.serviceType,
    status: appointments.status,
    // De onde a nota veio. O relatório dizia o que aconteceu com ela e não
    // dizia se ela nasceu aqui ou chegou pelo acervo do Agiliza.
    source: appointments.source,
    scheduledFor: appointments.scheduledFor,
    receivedAt: appointments.receivedAt,
    // A nota recusada aparece no relatório como qualquer outra; sem o motivo,
    // a linha diria "recusada" e não diria por quê.
    rejectionReason: appointments.rejectionReason,
    // A nota que travou e depois fechou continua concluída — mas o relatório
    // precisa dizer que ela passou por ali, senão ela é indistinguível da que
    // entrou direto.
    backlogReasonCode: appointments.backlogReasonCode,
    backlogReason: appointments.backlogReason,
    treatedAt: appointments.treatedAt,
  };

  const base = db.select(colunas).from(appointments).innerJoin(users, eq(appointments.supplierId, users.id));
  const contagem = db.select({ total: count() }).from(appointments).innerJoin(users, eq(appointments.supplierId, users.id));
  const [linhas, totais] = await Promise.all([
    (onde ? base.where(onde) : base).orderBy(desc(appointments.scheduledFor)).limit(filtros.limite),
    onde ? contagem.where(onde) : contagem,
  ]);
  return { linhas, total: Number(totais[0]?.total ?? 0) };
}

/**
 * A nota de serviço: entra sem XML, registrada pela operação.
 *
 * Serviço não emite nota com XML de produto — vem um PDF, às vezes nem isso —,
 * e mesmo assim precisa de agendamento, de pedido de compra e de recebimento
 * como qualquer outra. Fica na mesma tabela das demais, com a origem marcada,
 * para aparecer na mesma agenda e no mesmo relatório.
 */
export async function createServiceNoteAppointment(input: {
  supplierId: number;
  invoiceNumber: string;
  recipientCnpj: string;
  scheduledFor: Date;
  purchaseOrder: string;
  documentStorageKey: string | null;
  documentUrl: string | null;
  documentFileName: string | null;
  createdById: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const fornecedor = await getUserById(input.supplierId);
  if (!fornecedor) throw new Error("Fornecedor não encontrado.");

  const resultado = await db.transaction(async tx => {
    const inserido = await tx.insert(appointments).values({
      supplierId: input.supplierId,
      serviceType: `Nota de serviço ${input.invoiceNumber}`.slice(0, 80),
      scheduledFor: input.scheduledFor,
      notes: "Nota de serviço registrada pela operação, sem XML.",
      source: "servico",
      invoiceNumber: input.invoiceNumber,
      purchaseOrder: input.purchaseOrder,
      invoiceSupplierName: fornecedor.companyName ?? fornecedor.name,
      // O CNPJ vem do cadastro do fornecedor: é o que a tela promete ao dizer
      // "o CNPJ é puxado do cadastro".
      invoiceSupplierCnpj: fornecedor.companyCnpj,
      recipientCnpj: input.recipientCnpj,
      xmlStorageKey: input.documentStorageKey,
      xmlUrl: input.documentUrl,
      xmlFileName: input.documentFileName,
      status: "scheduled",
      handledBy: input.createdById,
    });
    const appointmentId = Number(inserido[0].insertId);
    await tx.insert(appointmentStatusHistory).values([
      { appointmentId, previousStatus: null, nextStatus: "pending", handledBy: input.createdById, eventNote: "Nota de serviço registrada pela operação." },
      { appointmentId, previousStatus: "pending", nextStatus: "scheduled", handledBy: input.createdById, eventNote: "Data combinada no registro da nota de serviço.", nextScheduledFor: input.scheduledFor },
    ]);
    return appointmentId;
  });
  return getAppointmentById(resultado);
}

/**
 * Fornecedores aprovados, para a operação escolher ao registrar uma nota.
 *
 * Só o que a escolha precisa: quem é e qual o CNPJ. Uma nota de serviço é
 * pendurada numa empresa que já existe no portal, e não num nome digitado à
 * mão — do contrário a mesma empresa apareceria com três grafias no relatório.
 */
export async function listSupplierOptions() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ id: users.id, name: users.name, companyName: users.companyName, companyCnpj: users.companyCnpj })
    .from(users)
    .where(and(eq(users.role, "supplier"), eq(users.accessStatus, "approved")))
    .orderBy(users.companyName);
}

// ---------------------------------------------------------------------------
// Empresas: o guarda-chuva sobre os CNPJs de um mesmo fornecedor
// ---------------------------------------------------------------------------

// O agrupamento de CNPJs por empresa não tem mais tela: o painel de Empresas
// saiu por não ter uso — cento e cinquenta e quatro CNPJs e nenhum grupo
// criado em meses. O que sobra aqui é o que a regra de acesso ainda consulta:
// quem pertence a uma empresa continua enxergando as notas dela.

/** As contas aprovadas de uma empresa — o alcance de quem pertence a ela. */
export async function listarIdsDaEmpresa(empresaId: number) {
  const db = await getDb();
  if (!db) return [];
  const linhas = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.companyId, empresaId), eq(users.role, "supplier"), eq(users.accessStatus, "approved")));
  return linhas.map(linha => linha.id);
}

// ---------------------------------------------------------------------------
// Pedidos de compra, lidos do relatório do SAP
// ---------------------------------------------------------------------------

export type ItemDePedidoGravavel = {
  purchaseOrder: string;
  item: string;
  sapCode: string | null;
  description: string | null;
  recipientCnpj: string | null;
  supplierCode: string | null;
  supplierName: string | null;
  orderedQuantity: string | null;
  pendingQuantity: string | null;
  unitPriceCents: number | null;
  totalCents: number | null;
  documentDate: Date | null;
};

/**
 * Grava a foto do relatório sem perder o que saiu dele.
 *
 * O arquivo lista os pedidos em aberto: um item entregue por completo deixa de
 * aparecer. Apagar a linha junto levaria o código SAP embora, e quem precisa
 * dele é justamente a nota atrasada, que chega depois. Por isso o que sumiu é
 * marcado com a data em que sumiu — sai da conferência de saldo, fica no
 * cadastro.
 */
export async function gravarPedidosDoSap(itens: ItemDePedidoGravavel[], opcoes: { lote?: number } = {}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  // Sem os milissegundos de propósito: a coluna é TIMESTAMP, que guarda só o
  // segundo. Com a hora "quebrada", a própria linha recém-gravada ficava mais
  // antiga que este instante e era marcada como ausente no mesmo comando.
  const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
  const lote = opcoes.lote ?? 500;
  let gravados = 0;

  for (let inicio = 0; inicio < itens.length; inicio += lote) {
    const parte = itens.slice(inicio, inicio + lote);
    if (!parte.length) continue;
    await db
      .insert(purchaseOrderItems)
      .values(parte.map(item => ({ ...item, updatedAt: agora, missingSince: null })))
      .onDuplicateKeyUpdate({
        set: {
          sapCode: sql`VALUES(${purchaseOrderItems.sapCode})`,
          description: sql`VALUES(${purchaseOrderItems.description})`,
          recipientCnpj: sql`VALUES(${purchaseOrderItems.recipientCnpj})`,
          supplierCode: sql`VALUES(${purchaseOrderItems.supplierCode})`,
          supplierName: sql`VALUES(${purchaseOrderItems.supplierName})`,
          orderedQuantity: sql`VALUES(${purchaseOrderItems.orderedQuantity})`,
          pendingQuantity: sql`VALUES(${purchaseOrderItems.pendingQuantity})`,
          unitPriceCents: sql`VALUES(${purchaseOrderItems.unitPriceCents})`,
          totalCents: sql`VALUES(${purchaseOrderItems.totalCents})`,
          documentDate: sql`VALUES(${purchaseOrderItems.documentDate})`,
          updatedAt: agora,
          // Voltou a aparecer: deixa de estar ausente.
          missingSince: null,
        },
      });
    gravados += parte.length;
  }

  // O que não veio neste arquivo saiu do relatório de pendências. A data só é
  // marcada na primeira vez: ela responde "sumiu quando?", não "continua
  // sumido desde ontem".
  const ausentes = await db
    .update(purchaseOrderItems)
    .set({ missingSince: agora })
    .where(and(lt(purchaseOrderItems.updatedAt, agora), isNull(purchaseOrderItems.missingSince)));

  return { gravados, marcadosComoAusentes: Number(ausentes[0]?.affectedRows ?? 0) };
}

/** Os itens que um pedido esperava — a conferência da nota é contra isto. */
export async function itensDoPedido(pedidos: string[]) {
  const db = await getDb();
  if (!db || !pedidos.length) return [];
  return db
    .select()
    .from(purchaseOrderItems)
    .where(inArray(purchaseOrderItems.purchaseOrder, pedidos))
    // O item é texto no SAP ("10", "100"), e em ordem de texto o 100 vem antes
    // do 20. Ordenado como número, a lista sai na sequência do pedido.
    .orderBy(asc(purchaseOrderItems.purchaseOrder), sql`CAST(${purchaseOrderItems.item} AS UNSIGNED)`);
}

/** Quantos itens de pedido existem e quando o relatório foi lido pela última vez. */
export async function situacaoDosPedidos() {
  const db = await getDb();
  if (!db) return { itens: 0, pedidos: 0, emAberto: 0, atualizadoEm: null as Date | null };
  const linhas = await db
    .select({
      itens: count(),
      pedidos: sql<number>`COUNT(DISTINCT ${purchaseOrderItems.purchaseOrder})`,
      emAberto: sql<number>`SUM(CASE WHEN ${purchaseOrderItems.missingSince} IS NULL THEN 1 ELSE 0 END)`,
      atualizadoEm: sql<Date | null>`MAX(${purchaseOrderItems.updatedAt})`,
    })
    .from(purchaseOrderItems);
  const linha = linhas[0];
  return {
    itens: Number(linha?.itens ?? 0),
    pedidos: Number(linha?.pedidos ?? 0),
    emAberto: Number(linha?.emAberto ?? 0),
    atualizadoEm: linha?.atualizadoEm ? new Date(linha.atualizadoEm) : null,
  };
}

// ---------------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------------

/**
 * A tentativa fica gravada antes de começar, e não depois de terminar.
 *
 * Backup que morre no meio — o processo reiniciou, o bucket recusou — não
 * deixaria rastro nenhum se o registro só fosse gravado no fim. Aí a tela diria
 * "último backup: anteontem" sem explicar o que houve ontem.
 */
export async function registrarInicioDeBackup(origem: "automatico" | "manual"): Promise<number | null> {
  const db = await getDb();
  if (!db) return null;
  const [resultado] = await db.insert(backupRuns).values({ origin: origem, startedAt: new Date() });
  return (resultado as unknown as { insertId: number }).insertId ?? null;
}

export async function registrarFimDeBackup(id: number | null, dados: { chave: string; linhas: number; bytes: number }): Promise<void> {
  const db = await getDb();
  if (!db || id === null) return;
  await db
    .update(backupRuns)
    .set({ finishedAt: new Date(), storageKey: dados.chave, rowCount: dados.linhas, sizeBytes: dados.bytes })
    .where(eq(backupRuns.id, id));
}

export async function registrarFalhaDeBackup(id: number | null, erro: unknown): Promise<void> {
  const db = await getDb();
  if (!db || id === null) return;
  const mensagem = (erro instanceof Error ? erro.message : String(erro)).slice(0, 500);
  await db.update(backupRuns).set({ error: mensagem }).where(eq(backupRuns.id, id));
}

/** O último backup que chegou ao fim. É o que diz se a proteção está viva. */
/**
 * As cópias do banco que o sistema gerou e que ainda dá para baixar.
 *
 * Só as que terminaram e gravaram arquivo: tentativa que falhou não tem o que
 * baixar, e oferecê-la seria prometer um arquivo que não existe.
 */
export async function backupsDisponiveis(limite = 20) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: backupRuns.id,
      origin: backupRuns.origin,
      finishedAt: backupRuns.finishedAt,
      storageKey: backupRuns.storageKey,
      rowCount: backupRuns.rowCount,
      sizeBytes: backupRuns.sizeBytes,
    })
    .from(backupRuns)
    .where(and(isNotNull(backupRuns.finishedAt), isNotNull(backupRuns.storageKey)))
    .orderBy(desc(backupRuns.finishedAt))
    .limit(limite);
}

/**
 * A chave é de um backup que este sistema gerou?
 *
 * A tela manda a chave de volta para pedir o link, e sem esta conferência a
 * rota de download viraria um jeito de ler qualquer arquivo do bucket — XML de
 * nota de fornecedor inclusive. O que vale é o que está gravado aqui, não o que
 * o navegador mandou.
 */
export async function backupConhecido(chave: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const linhas = await db
    .select({ id: backupRuns.id })
    .from(backupRuns)
    .where(and(eq(backupRuns.storageKey, chave), isNotNull(backupRuns.finishedAt)))
    .limit(1);
  return linhas.length > 0;
}

export async function ultimoBackupConcluido() {
  const db = await getDb();
  if (!db) return null;
  const linhas = await db
    .select()
    .from(backupRuns)
    .where(isNotNull(backupRuns.finishedAt))
    .orderBy(desc(backupRuns.finishedAt))
    .limit(1);
  return linhas[0] ?? null;
}

/**
 * Quando começou a haver histórico de backup.
 *
 * Serve de régua para o caso em que nenhum backup jamais deu certo: sem um
 * sucesso para contar a partir dele, a primeira tentativa é a data mais antiga
 * que se pode afirmar. Sem isso, "faz dois dias que não tem backup bom" não
 * teria de onde contar num sistema que nunca teve um.
 */
export async function inicioDoHistoricoDeBackup(): Promise<Date | null> {
  const db = await getDb();
  if (!db) return null;
  const linhas = await db
    .select({ startedAt: backupRuns.startedAt })
    .from(backupRuns)
    .orderBy(asc(backupRuns.startedAt))
    .limit(1);
  return linhas[0]?.startedAt ?? null;
}

/** Quando este aviso saiu pela última vez — nulo se nunca saiu. */
export async function ultimoAvisoEnviado(tipo: string): Promise<Date | null> {
  const db = await getDb();
  if (!db) return null;
  const linhas = await db
    .select({ sentAt: systemAlerts.sentAt })
    .from(systemAlerts)
    .where(eq(systemAlerts.kind, tipo))
    .orderBy(desc(systemAlerts.sentAt))
    .limit(1);
  return linhas[0]?.sentAt ?? null;
}

/** Anota que o aviso saiu. É o que segura o próximo. */
export async function registrarAvisoEnviado(tipo: string, detalhe: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.insert(systemAlerts).values({ kind: tipo, sentAt: new Date(), detail: detalhe.slice(0, 500) });
}

/** Para quem mandar um aviso do sistema: os administradores que ainda entram. */
export async function emailsDosAdministradores(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const linhas = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.accessStatus, "approved"), isNotNull(users.email)));
  return linhas.map(linha => (linha.email ?? "").trim()).filter(email => email.includes("@"));
}

/** As últimas tentativas, com falhas e tudo, para a tela de manutenção. */
export async function ultimasTentativasDeBackup(quantas = 5) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(backupRuns).orderBy(desc(backupRuns.startedAt)).limit(quantas);
}

/**
 * A nota já está no sistema?
 *
 * Procura pelo critério que a identifica — chave de acesso, ou CNPJ do emitente
 * com o número —, e devolve o registro que já existe para a tela poder dizer
 * qual é e onde encontrá-lo. Dizer só "duplicada" mandaria a pessoa procurar
 * no escuro.
 */
export async function notaJaRegistrada(chave: ChaveDeDuplicidade) {
  const db = await getDb();
  if (!db) return null;
  const condicao =
    chave.tipo === "chaveDeAcesso"
      ? // Os últimos 44 caracteres, porque alguns XML gravam a chave com o
        // prefixo "NFe" na frente. Sem `REGEXP_REPLACE`, que exige MySQL 8.
        sql`RIGHT(REPLACE(REPLACE(${appointments.invoiceAccessKey}, ' ', ''), '-', ''), 44) = ${chave.chave}`
      : and(
          // O CNPJ vale contra os dois lados: o emitente lido do XML e a
          // empresa do login que enviou. A mesma nota chega com um ou com o
          // outro conforme o caminho — XML, nota de serviço ou acervo — e
          // olhar só uma coluna deixava a segunda cópia entrar.
          or(eq(appointments.invoiceSupplierCnpj, chave.cnpj), eq(users.companyCnpj, chave.cnpj)),
          // Compara sem os zeros da frente: "000123" e "123" são a mesma nota.
          sql`TRIM(LEADING '0' FROM ${appointments.invoiceNumber}) = ${chave.numero}`,
        );
  const linhas = await db
    .select({
      id: appointments.id,
      invoiceNumber: appointments.invoiceNumber,
      invoiceSupplierName: appointments.invoiceSupplierName,
      status: appointments.status,
      source: appointments.source,
      createdAt: appointments.createdAt,
      scheduledFor: appointments.scheduledFor,
    })
    .from(appointments)
    .innerJoin(users, eq(users.id, appointments.supplierId))
    .where(condicao)
    .orderBy(desc(appointments.createdAt))
    .limit(1);
  return linhas[0] ?? null;
}

/**
 * As notas que já estão repetidas no banco.
 *
 * A trava impede novas duplicatas, mas não desfaz as que entraram antes dela —
 * e sem enxergar as antigas é impossível saber se a trava está funcionando ou
 * se o que está na tela é herança. Também é o levantamento que precisa vir
 * antes de o banco passar a recusar repetição por conta própria: uma restrição
 * criada com duplicata lá dentro não sobe.
 */
export async function notasRepetidas(limite = 50) {
  const db = await getDb();
  if (!db) return [];

  const chaveNormalizada = sql<string>`RIGHT(REPLACE(REPLACE(${appointments.invoiceAccessKey}, ' ', ''), '-', ''), 44)`;
  const numeroNormalizado = sql<string>`TRIM(LEADING '0' FROM ${appointments.invoiceNumber})`;

  const porChave = await db
    .select({ chave: chaveNormalizada, quantas: count() })
    .from(appointments)
    .where(and(isNotNull(appointments.invoiceAccessKey), ne(appointments.invoiceAccessKey, "")))
    .groupBy(chaveNormalizada)
    .having(sql`count(*) > 1`)
    .limit(limite);

  const porFornecedor = await db
    .select({ cnpj: appointments.invoiceSupplierCnpj, numero: numeroNormalizado, quantas: count() })
    .from(appointments)
    .where(
      and(
        or(isNull(appointments.invoiceAccessKey), eq(appointments.invoiceAccessKey, "")),
        isNotNull(appointments.invoiceSupplierCnpj),
        ne(appointments.invoiceSupplierCnpj, ""),
        isNotNull(appointments.invoiceNumber),
        ne(appointments.invoiceNumber, ""),
      ),
    )
    .groupBy(appointments.invoiceSupplierCnpj, numeroNormalizado)
    .having(sql`count(*) > 1`)
    .limit(limite);

  /**
   * A terceira regra: a empresa de quem enviou, e não o emitente lido do XML.
   *
   * As notas trazidas do acervo antigo não têm chave nem CNPJ do emitente — o
   * relatório não traz nenhum dos dois —, então as duas primeiras regras não
   * enxergam a duplicata delas. E era justamente ali que a repetição nascia: a
   * importação procurava a nota pelo login, e uma empresa com dois logins
   * ganhava duas cópias da mesma nota. Esta regra usa a chave que a importação
   * passou a usar: CNPJ da empresa e número da nota.
   */
  const porEmpresa = await db
    .select({ cnpj: users.companyCnpj, numero: numeroNormalizado, quantas: count() })
    .from(appointments)
    .innerJoin(users, eq(users.id, appointments.supplierId))
    .where(
      and(
        or(isNull(appointments.invoiceAccessKey), eq(appointments.invoiceAccessKey, "")),
        or(isNull(appointments.invoiceSupplierCnpj), eq(appointments.invoiceSupplierCnpj, "")),
        isNotNull(users.companyCnpj),
        ne(users.companyCnpj, ""),
        isNotNull(appointments.invoiceNumber),
        ne(appointments.invoiceNumber, ""),
      ),
    )
    .groupBy(users.companyCnpj, numeroNormalizado)
    .having(sql`count(*) > 1`)
    .limit(limite);

  const colunas = {
    id: appointments.id,
    invoiceNumber: appointments.invoiceNumber,
    invoiceSupplierName: appointments.invoiceSupplierName,
    invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
    status: appointments.status,
    source: appointments.source,
    // Quem tem MIRO tem lançamento no SAP: é a cópia que não pode sumir.
    miroNumber: appointments.miroNumber,
    createdAt: appointments.createdAt,
  };

  type NotaRepetida = { id: number; invoiceNumber: string | null; invoiceSupplierName: string | null; invoiceSupplierCnpj: string | null; status: string; source: string; miroNumber: string | null; createdAt: Date };
  const grupos: { identidade: string; porQue: "chave de acesso" | "fornecedor e número" | "empresa e número"; notas: NotaRepetida[] }[] = [];

  for (const linha of porChave) {
    const notas = await db.select(colunas).from(appointments).where(sql`${chaveNormalizada} = ${linha.chave}`).orderBy(asc(appointments.createdAt));
    grupos.push({ identidade: linha.chave, porQue: "chave de acesso", notas });
  }
  for (const linha of porFornecedor) {
    const notas = await db
      .select(colunas)
      .from(appointments)
      .where(and(eq(appointments.invoiceSupplierCnpj, linha.cnpj ?? ""), sql`${numeroNormalizado} = ${linha.numero}`, or(isNull(appointments.invoiceAccessKey), eq(appointments.invoiceAccessKey, ""))))
      .orderBy(asc(appointments.createdAt));
    grupos.push({ identidade: `NF ${linha.numero} · CNPJ ${linha.cnpj}`, porQue: "fornecedor e número", notas });
  }
  for (const linha of porEmpresa) {
    const notas = await db
      .select(colunas)
      .from(appointments)
      .innerJoin(users, eq(users.id, appointments.supplierId))
      .where(
        and(
          eq(users.companyCnpj, linha.cnpj ?? ""),
          sql`${numeroNormalizado} = ${linha.numero}`,
          or(isNull(appointments.invoiceAccessKey), eq(appointments.invoiceAccessKey, "")),
          or(isNull(appointments.invoiceSupplierCnpj), eq(appointments.invoiceSupplierCnpj, "")),
        ),
      )
      .orderBy(asc(appointments.createdAt));
    grupos.push({ identidade: `NF ${linha.numero} · empresa ${linha.cnpj}`, porQue: "empresa e número", notas });
  }
  // A mais recente primeiro: é a que interessa conferir.
  return grupos.sort((a, b) => (b.notas.at(-1)?.createdAt.getTime() ?? 0) - (a.notas.at(-1)?.createdAt.getTime() ?? 0));
}

/**
 * Apaga uma das cópias de uma nota repetida.
 *
 * É a única exclusão de nota que o sistema tem, e ela é estreita de
 * propósito: só apaga o que a conferência de repetidas apontou, e só
 * enquanto sobrar outra cópia. Sem essa trava, o mesmo botão que limpa
 * duplicata vira o botão que apaga a nota errada — e nota apagada leva junto
 * mensagem, histórico, anotação interna e sugestão, que o banco remove em
 * cascata.
 *
 * A exclusão fica registrada em `systemAlerts`: a linha da nota some, então o
 * rastro precisa morar fora dela. Sem isso, "sumiu uma nota" viraria uma
 * pergunta sem resposta.
 */
export async function excluirNotaRepetida(input: { appointmentId: number; adminId: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const alvo = (
    await db
      .select({
        id: appointments.id,
        invoiceNumber: appointments.invoiceNumber,
        invoiceAccessKey: appointments.invoiceAccessKey,
        invoiceSupplierCnpj: appointments.invoiceSupplierCnpj,
        supplierId: appointments.supplierId,
        status: appointments.status,
        source: appointments.source,
        miroNumber: appointments.miroNumber,
      })
      .from(appointments)
      .where(eq(appointments.id, input.appointmentId))
      .limit(1)
  )[0];
  if (!alvo) throw new Error("Nota não encontrada.");

  // Precisa existir outra cópia — pela chave, pelo emitente ou pela empresa de
  // quem enviou, que são as três regras da conferência.
  const grupos = await notasRepetidas(200);
  const grupo = grupos.find(item => item.notas.some(nota => nota.id === alvo.id));
  if (!grupo) throw new Error("Esta nota não aparece como repetida. Aqui só se apaga cópia de nota repetida.");
  if (grupo.notas.length < 2) throw new Error("Esta é a única cópia da nota. Apagar deixaria a entrega sem registro.");

  return apagarCopiaDaNota(alvo.id, input.adminId);
}

/**
 * Apaga uma cópia e deixa escrito o que foi embora com ela.
 *
 * Quem chama é que responde por "esta é mesmo uma cópia" — aqui só se apaga. O
 * resumo é gravado antes da exclusão porque depois dela não há mais o que
 * contar: é ele que responde, meses depois, o que existia naquele registro.
 */
async function apagarCopiaDaNota(appointmentId: number, adminId: number, motivo: "nota-repetida-excluida" | "nota-excluida" = "nota-repetida-excluida") {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const alvo = (
    await db
      .select({
        id: appointments.id,
        invoiceNumber: appointments.invoiceNumber,
        status: appointments.status,
        source: appointments.source,
        miroNumber: appointments.miroNumber,
      })
      .from(appointments)
      .where(eq(appointments.id, appointmentId))
      .limit(1)
  )[0];
  if (!alvo) throw new Error("Nota não encontrada.");

  const [mensagens] = await db
    .select({ total: count() })
    .from(appointmentMessages)
    .where(eq(appointmentMessages.appointmentId, alvo.id));
  const [historico] = await db
    .select({ total: count() })
    .from(appointmentStatusHistory)
    .where(eq(appointmentStatusHistory.appointmentId, alvo.id));

  const resumo = [
    `NF ${alvo.invoiceNumber ?? "sem número"}`,
    `id ${alvo.id}`,
    `status ${alvo.status}`,
    `origem ${alvo.source}`,
    alvo.miroNumber ? `MIRO ${alvo.miroNumber}` : null,
    `${mensagens?.total ?? 0} mensagem(ns)`,
    `${historico?.total ?? 0} linha(s) de histórico`,
    `apagada pelo usuário ${adminId}`,
  ]
    .filter(Boolean)
    .join(" · ");

  await db.delete(appointments).where(eq(appointments.id, alvo.id));
  await db.insert(systemAlerts).values({ kind: motivo, sentAt: new Date(), detail: resumo.slice(0, 500) });
  console.warn(`[Nota apagada] ${resumo}`);
  return { apagada: alvo.id, resumo };
}

/**
 * Apaga de uma vez as cópias de um grupo, deixando a que carrega mais trabalho.
 *
 * Apagar uma por uma funciona com três notas e não funciona com trinta — e é
 * com trinta que alguém erra e apaga a cópia errada. Qual fica é decidido por
 * regra escrita (`copiaQueFica`), e não por quem está com o mouse na mão.
 *
 * A validação é feita sobre o grupo recém-lido, e não nota a nota: reconferir
 * cada uma custaria uma varredura inteira do banco por cópia apagada. O que
 * garante a segurança é o recorte — só saem as cópias que `copiasQueSaem`
 * devolve, e ela nunca devolve todas.
 */
export async function limparCopiasRepetidas(input: { identidade: string; adminId: number }) {
  const grupos = await notasRepetidas(200);
  const grupo = grupos.find(item => item.identidade === input.identidade);
  if (!grupo) throw new Error("Este grupo não aparece mais como repetido. Recarregue a lista.");
  const fica = copiaQueFica(grupo.notas);
  const saem = copiasQueSaem(grupo.notas);
  if (!fica || !saem.length) throw new Error("Não há cópia para apagar neste grupo.");

  const resumos: string[] = [];
  for (const nota of saem) {
    const { resumo } = await apagarCopiaDaNota(nota.id, input.adminId);
    resumos.push(resumo);
  }
  return { fica: fica.id, apagadas: saem.map(nota => nota.id), resumos };
}

/**
 * Quantas mensagens cada nota tem, e quantas ainda não foram lidas.
 *
 * O sino do topo avisa que existe mensagem nova, mas não diz em qual nota — e
 * um fornecedor com vinte notas na lista teria que abrir uma por uma para
 * descobrir onde está a resposta. Contar por nota é o que permite marcar a
 * conversa certa.
 *
 * O total vem junto porque só o não lido some assim que a conversa é aberta, e
 * a nota volta a parecer que nunca teve conversa nenhuma. Quem olha a lista
 * depois não tem como saber que ali houve tratativa. O total não zera: a marca
 * fica, muda só de cor quando não há mais nada novo.
 */
export async function contarMensagensPorNota(input: { userId: number; isOperator: boolean; empresas?: EscopoDeEmpresas }) {
  const db = await getDb();
  if (!db) return [];
  // O fornecedor só conta o que está nas notas dele; quem cuida da agenda vê
  // as da empresa que atende, como já acontece no sino.
  const daEmpresa = condicaoDaEmpresa(input.empresas);
  const escopo = input.isOperator ? (daEmpresa ? [daEmpresa] : []) : [eq(appointments.supplierId, input.userId)];
  return db
    .select({
      appointmentId: appointmentMessages.appointmentId,
      total: count(),
      // O número do vermelho é desta pessoa: o que um colega já leu continua
      // contando para ela. Mensagem apagada não conta.
      naoLidas: sql<number>`sum(case when ${naoLidaPara(input)} then 1 else 0 end)`.mapWith(Number),
    })
    .from(appointmentMessages)
    .innerJoin(appointments, eq(appointmentMessages.appointmentId, appointments.id))
    .innerJoin(users, eq(appointmentMessages.senderId, users.id))
    .leftJoin(appointmentMessageReads, juntarLeituraDe(input.userId))
    .where(and(...escopo))
    .groupBy(appointmentMessages.appointmentId);
}

/**
 * Todos os fornecedores que o sistema conhece, com e sem login no portal.
 *
 * São duas listas que ninguém cruzava: quem tem conta no portal, e quem aparece
 * nas notas — o acervo trazido do sistema antigo, onde estão fornecedores que
 * nunca foram chamados para cá. Quem ainda não tem cadastro é justamente a
 * lista que interessa para chamar; e ela não existe em lugar nenhum hoje.
 *
 * O CNPJ é o que junta os dois lados. O e-mail só existe do lado do portal: o
 * acervo nunca trouxe e-mail nenhum.
 */
/** Uma linha do panorama: o fornecedor, tenha ele conta no portal ou não. */
export type FornecedorDoPanorama = {
  cnpj: string | null;
  nome: string | null;
  temLogin: boolean;
  contato: string | null;
  email: string | null;
  accessStatus: UserAccessStatus | null;
  lastSignedIn: Date | null;
  criadoEm: Date | null;
  notas: number;
  ultimaNota: Date | null;
};

export async function panoramaDeFornecedores(): Promise<FornecedorDoPanorama[]> {
  const db = await getDb();
  if (!db) return [];

  const contas = await listSupplierAccounts();

  // O que as notas sabem de cada CNPJ: o nome que o fornecedor usa e quantas
  // notas já mandou.
  const nasNotas = await db
    .select({
      cnpj: appointments.invoiceSupplierCnpj,
      nome: sql<string>`MAX(${appointments.invoiceSupplierName})`,
      notas: count(),
      ultimaNota: sql<Date>`MAX(${appointments.createdAt})`,
    })
    .from(appointments)
    .where(and(isNotNull(appointments.invoiceSupplierCnpj), ne(appointments.invoiceSupplierCnpj, "")))
    .groupBy(appointments.invoiceSupplierCnpj);

  const porCnpj = new Map(nasNotas.map(linha => [normalizeCnpj(linha.cnpj ?? "") ?? "", linha]));
  const comConta = new Set<string>();

  const linhas: FornecedorDoPanorama[] = contas.map(conta => {
    const cnpj = normalizeCnpj(conta.companyCnpj ?? "") ?? "";
    if (cnpj) comConta.add(cnpj);
    const notas = porCnpj.get(cnpj);
    return {
      cnpj: cnpj || null,
      // O nome do cadastro manda: foi ele que a pessoa escreveu ao se
      // cadastrar. O da nota entra quando o cadastro não tem.
      nome: conta.companyName || notas?.nome || null,
      temLogin: true,
      contato: conta.name,
      email: conta.email,
      accessStatus: conta.accessStatus,
      lastSignedIn: conta.lastSignedIn,
      criadoEm: conta.createdAt,
      notas: notas?.notas ?? 0,
      ultimaNota: notas?.ultimaNota ?? null,
    };
  });

  // Os que só aparecem nas notas: sem conta, sem e-mail, com o nome que a nota
  // trouxe. É a lista de quem falta chamar para o portal.
  for (const [cnpj, linha] of Array.from(porCnpj.entries())) {
    if (!cnpj || comConta.has(cnpj)) continue;
    linhas.push({
      cnpj,
      nome: linha.nome ?? null,
      temLogin: false,
      contato: null,
      email: null,
      accessStatus: null,
      lastSignedIn: null,
      criadoEm: null,
      notas: linha.notas,
      ultimaNota: linha.ultimaNota,
    });
  }

  // Quem tem mais nota primeiro: é quem mais importa ter no portal.
  return linhas.sort((a, b) => b.notas - a.notas || (a.nome ?? "").localeCompare(b.nome ?? ""));
}

/**
 * Uma linha no histórico da nota que não muda o status dela.
 *
 * Serve para registrar o que o sistema fez sozinho — avisar o fornecedor, por
 * exemplo. Sem isso, "o fornecedor foi avisado?" seria pergunta sem resposta, e
 * quem cobra a entrega não teria como saber se o aviso saiu.
 */
export async function registrarNoHistorico(input: { appointmentId: number; status: AppointmentStatus; handledBy: number; eventNote: string }) {
  const db = await getDb();
  if (!db) return;
  await db.insert(appointmentStatusHistory).values({
    appointmentId: input.appointmentId,
    previousStatus: input.status,
    nextStatus: input.status,
    handledBy: input.handledBy,
    eventNote: input.eventNote,
  });
}

/**
 * Marca (ou desmarca) a nota como prioridade do planejamento.
 *
 * A urgência que vem do número do pedido continua valendo e não é apagada por
 * isto: são duas origens para o mesmo aviso. Esta existe para a entrega que o
 * ERP não sabe que virou urgente — o estoque acabou, a cirurgia foi
 * antecipada — e quem sabe disso é quem planeja.
 *
 * Fica no histórico da nota com quem marcou: prioridade que aparece sem dono é
 * prioridade que ninguém revisa.
 */
/**
 * Corrige o pedido de compra de uma nota que entrou sem ele.
 *
 * O pedido é obrigatório quando o fornecedor envia pelo portal, mas há dois
 * caminhos em que ele pode faltar: o recebimento sem agendamento, que lê o
 * pedido do XML — e nem todo XML o traz —, e o acervo importado, que herda o
 * que a planilha tinha. A nota ficava com "Não informado" para sempre: sem
 * pedido não há contra o que conferir, e ninguém tinha como consertar sem
 * mexer no banco.
 *
 * A troca fica no histórico com o valor anterior. Pedido é o que liga a nota à
 * compra; trocar isso em silêncio seria apagar o rastro de uma conferência.
 */
export async function definirPedidoDaNota(input: {
  appointmentId: number;
  status: AppointmentStatus;
  purchaseOrder: string;
  anterior: string | null;
  handledBy: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const agora = new Date();
  await db.transaction(async tx => {
    await tx.update(appointments).set({ purchaseOrder: input.purchaseOrder, updatedAt: agora }).where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.status,
      nextStatus: input.status,
      handledBy: input.handledBy,
      eventNote: input.anterior
        ? `Pedido de compra alterado de ${input.anterior} para ${input.purchaseOrder}.`
        : `Pedido de compra informado: ${input.purchaseOrder}.`,
    });
  });
  return getAppointmentById(input.appointmentId);
}

export async function marcarUrgencia(input: { appointmentId: number; status: AppointmentStatus; urgente: boolean; motivo: string | null; handledBy: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const agora = new Date();
  await db.transaction(async tx => {
    await tx
      .update(appointments)
      .set(
        input.urgente
          ? { urgenteMarcadoEm: agora, urgenteMarcadoPor: input.handledBy, urgenteMotivo: input.motivo, updatedAt: agora }
          : { urgenteMarcadoEm: null, urgenteMarcadoPor: null, urgenteMotivo: null, updatedAt: agora },
      )
      .where(eq(appointments.id, input.appointmentId));
    await tx.insert(appointmentStatusHistory).values({
      appointmentId: input.appointmentId,
      previousStatus: input.status,
      nextStatus: input.status,
      handledBy: input.handledBy,
      eventNote: input.urgente ? `Marcada como urgente pelo planejamento${input.motivo ? `: ${input.motivo}` : "."}` : "Urgência retirada pelo planejamento.",
    });
  });
  return getAppointmentById(input.appointmentId);
}

/**
 * O limite de recados por pessoa numa hora.
 *
 * Não é desconfiança de quem escreve: é que a caixa precisa continuar legível
 * para quem lê. Cinco recados numa hora já é muito para uma pessoa só; o que
 * passa disso costuma ser o mesmo assunto repetido ou um teste de teclado.
 */
export const LIMITE_DE_FEEDBACK_POR_HORA = 5;

export async function registrarFeedback(input: { userId: number; mensagem?: string | null; nota?: number | null; pagina?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000);
  const [recentes] = await db
    .select({ total: count() })
    .from(feedbacks)
    .where(and(eq(feedbacks.userId, input.userId), gte(feedbacks.createdAt, umaHoraAtras)));
  if ((recentes?.total ?? 0) >= LIMITE_DE_FEEDBACK_POR_HORA) {
    throw new Error("Você já mandou vários recados na última hora. Aguarde um pouco para mandar outro.");
  }

  await db.insert(feedbacks).values({
    userId: input.userId,
    nota: ehNotaValida(input.nota) ? input.nota : null,
    mensagem: input.mensagem?.trim().slice(0, 1000) || null,
    pagina: input.pagina?.slice(0, 255) || null,
  });
}

/**
 * Os recados, do mais novo para o mais velho, com quem escreveu.
 *
 * O nome da empresa importa mais do que o da pessoa: "a transportadora tal não
 * consegue anexar o XML" é um problema, "o João não consegue" é um chamado.
 */
export async function listarFeedbacks(limite = 50) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: feedbacks.id,
      nota: feedbacks.nota,
      mensagem: feedbacks.mensagem,
      pagina: feedbacks.pagina,
      createdAt: feedbacks.createdAt,
      lidoEm: feedbacks.lidoEm,
      autorNome: users.name,
      autorEmail: users.email,
      autorEmpresa: users.companyName,
      autorPerfil: users.role,
    })
    .from(feedbacks)
    .leftJoin(users, eq(users.id, feedbacks.userId))
    .orderBy(desc(feedbacks.createdAt))
    .limit(limite);
}

/**
 * As notas dadas ao portal, para a média e a distribuição.
 *
 * Lidas à parte da lista de recados: a lista mostra os cinquenta últimos, e a
 * média de cinquenta recados não é a média do portal.
 */
export async function notasDoPortal(desde?: Date) {
  const db = await getDb();
  if (!db) return [];
  const linhas = await db
    .select({ nota: feedbacks.nota })
    .from(feedbacks)
    .where(desde ? and(isNotNull(feedbacks.nota), gte(feedbacks.createdAt, desde)) : isNotNull(feedbacks.nota));
  return linhas.map(linha => linha.nota);
}

/** Quantos recados ainda não foram lidos — é o número do aviso na tela. */
export async function contarFeedbacksNaoLidos() {
  const db = await getDb();
  if (!db) return 0;
  const [linha] = await db.select({ total: count() }).from(feedbacks).where(isNull(feedbacks.lidoEm));
  return linha?.total ?? 0;
}

/**
 * Dar um recado por lido.
 *
 * Fica quem leu e quando: a caixa é compartilhada entre quem administra, e sem
 * isso dois leriam o mesmo recado sem saber que o outro já tinha visto.
 */
export async function marcarFeedbackLido(input: { feedbackId: number; adminId: number; lido: boolean }) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(feedbacks)
    .set(input.lido ? { lidoEm: new Date(), lidoPor: input.adminId } : { lidoEm: null, lidoPor: null })
    .where(eq(feedbacks.id, input.feedbackId));
}

/**
 * Guarda o aparelho que pediu aviso. O mesmo endpoint não se repete: reinscrever
 * o navegador troca o registro antigo, e não duplica.
 */
export async function salvarInscricaoDePush(input: { userId: number; endpoint: string; p256dh: string; auth: string }) {
  const db = await getDb();
  if (!db) return;
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, input.endpoint));
  await db.insert(pushSubscriptions).values(input);
}

/** Tira o aparelho da lista. Com `userId`, só a própria conta consegue tirar o seu. */
export async function removerInscricaoDePush(endpoint: string, userId?: number) {
  const db = await getDb();
  if (!db) return;
  const condicao = userId === undefined ? eq(pushSubscriptions.endpoint, endpoint) : and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId));
  await db.delete(pushSubscriptions).where(condicao);
}

/** Os aparelhos das contas liberadas que atendem a Operação. */
export async function listarInscricoesDaOperacao(papeis: readonly UserRole[]) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
    .from(pushSubscriptions)
    .innerJoin(users, eq(pushSubscriptions.userId, users.id))
    .where(and(inArray(users.role, [...papeis]), eq(users.accessStatus, "approved")));
}
