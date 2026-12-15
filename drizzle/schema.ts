import {
  boolean,
  datetime,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
  tinyint,
} from "drizzle-orm/mysql-core";
import { SITUACOES } from "../shared/presenca";

// "planejador" cuida da agenda sem confirmá-la: enxerga o painel, a lista de
// notas, o calendário e os relatórios, propõe datas ao Operador e acompanha o
// recebimento até concluir. O pátio e a administração ficam de fora.
//
// "planejador_leitura" vê as mesmas quatro telas e não mexe em nada: nem
// propõe data, nem escreve na tratativa, nem manda mensagem. É para quem
// precisa acompanhar a operação sem responder por ela.
export const userRoles = ["admin", "operator", "supplier", "portaria", "operacao", "planejador", "planejador_leitura"] as const;
export const appointmentStatuses = ["pending", "scheduled", "received", "completed", "backlog", "rejected"] as const;
// "importado" marca o histórico trazido de fora do portal (hoje, o acervo do
// sistema Agiliza). Sem um valor próprio, milhares de notas antigas ficariam
// indistinguíveis da operação do dia a dia na tela do operador e nos números do
// painel — com ele, dá para reconhecer a procedência e filtrar.
// "servico" é a nota de serviço: entra sem XML, registrada pela operação a
// partir do que o prestador mandou (às vezes só um PDF).
export const appointmentSources = ["portal", "manual_xml", "importado", "servico"] as const;
export const suggestionStatuses = ["pending", "accepted", "declined"] as const;
// A supplier login is approved on sight when it is the first for its CNPJ, and
// held for an operator's decision when it joins a company that already exists.
export const userAccessStatuses = ["approved", "pending", "rejected"] as const;

// Portaria (gate) module. A truck arriving at the unit opens an attendance:
// the gate registers it and decides the entry, the yard operation carries it
// through to conclusion. Every step is appended to attendanceEvents so the
// protocol can be audited later.
export const attendanceServiceTypes = ["coleta", "recebimento"] as const;
export const attendanceClassifications = ["amil", "llt", "rvd"] as const;
export const attendanceClassificationDetails = [
  "maternidade",
  "hospital",
  "mercado_livre",
  "correios",
  "braspress",
  "excargo",
  "rodonaves",
  "br4",
  "jamef",
  "cliente_retira",
  "dibpel",
  "nao_aplicavel",
] as const;
export const attendanceStatuses = [
  "aguardando",
  "aprovado",
  "recusado",
  "em_atendimento",
  "liberado",
  "concluido",
] as const;
export const attendanceEventTypes = [
  "chegada_registrada",
  "entrada_aprovada",
  "entrada_recusada",
  "atendimento_iniciado",
  "liberacao_registrada",
  "atendimento_concluido",
] as const;

export type UserRole = (typeof userRoles)[number];
export type AppointmentStatus = (typeof appointmentStatuses)[number];
export type AppointmentSource = (typeof appointmentSources)[number];
export type SuggestionStatus = (typeof suggestionStatuses)[number];
export type UserAccessStatus = (typeof userAccessStatuses)[number];
export type AttendanceServiceType = (typeof attendanceServiceTypes)[number];
export type AttendanceClassification = (typeof attendanceClassifications)[number];
export type AttendanceClassificationDetail = (typeof attendanceClassificationDetails)[number];
export type AttendanceStatus = (typeof attendanceStatuses)[number];
export type AttendanceEventType = (typeof attendanceEventTypes)[number];

/**
 * A empresa que agrupa CNPJs de um mesmo fornecedor.
 *
 * Um fornecedor grande entrega por várias filiais, cada uma com o seu CNPJ, e
 * quem acompanha é a mesma pessoa. Sem agrupamento, ela precisaria de um login
 * por filial e não veria o conjunto. A empresa é esse guarda-chuva: quem está
 * nela enxerga as notas de todos os CNPJs dela.
 */
export const companies = mysqlTable(
  "companies",
  {
    id: int("id").autoincrement().primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("companies_name_unique").on(table.name)]
);

export const users = mysqlTable(
  "users",
  {
    id: int("id").autoincrement().primaryKey(),
    openId: varchar("openId", { length: 64 }).notNull().unique(),
    name: text("name"),
    email: varchar("email", { length: 320 }),
    companyName: varchar("companyName", { length: 255 }),
    companyCnpj: varchar("companyCnpj", { length: 20 }),
    /** Vazio: a conta vê só o seu CNPJ. Preenchido: vê o da empresa inteira. */
    companyId: int("companyId").references(() => companies.id, { onDelete: "set null" }),
    loginMethod: varchar("loginMethod", { length: 64 }),
    passwordHash: varchar("passwordHash", { length: 255 }),
    role: mysqlEnum("role", userRoles).default("supplier").notNull(),
    /**
     * Para quais empresas da operação esta conta trabalha: "amil", "rvd" e
     * "llt", separadas por vírgula quando são mais de uma ("rvd,llt").
     *
     * Não é a empresa do fornecedor (`companyId`): é o cliente que o operador
     * ou o planejador atende, e é por ele que se decide quais notas a pessoa
     * enxerga. O cargo diz o que ela faz; este campo diz onde.
     *
     * Vazio vale "todas" só para o administrador. Para qualquer outro cargo
     * vazio é lido como Amil, porque o portal nasceu só com ela.
     */
    empresasOperadas: varchar("empresasOperadas", { length: 30 }),
    /**
     * E-mails extras que recebem os avisos do fornecedor — agendamento,
     * remarcação e recusa —, além do e-mail de login. O login não muda por
     * aqui: o comercial e a logística do fornecedor passam a saber da data sem
     * precisar da senha. Separados por vírgula, no máximo três.
     */
    emailsDeAviso: varchar("emailsDeAviso", { length: 1000 }),
    /**
     * A última novidade do portal que esta pessoa já viu (o id da lista em
     * shared/novidades.ts). A janela de novidades mostra só o que veio depois.
     */
    ultimaNovidadeVista: varchar("ultimaNovidadeVista", { length: 80 }),
    accessStatus: mysqlEnum("accessStatus", userAccessStatuses).default("approved").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
    /**
     * Até quando esta pessoa já viu os avisos de nota caindo no backlog.
     *
     * O aviso de backlog não tinha onde guardar "já vi": ele listava as últimas
     * notas travadas, e as mesmas trinta e duas voltavam toda vez que o sino
     * abria. Vazio quer dizer que a pessoa nunca limpou, e aí ela vê as últimas
     * como antes. Fica na conta, e não na nota, porque o que foi visto é visto
     * por alguém — limpar o meu sino não pode limpar o do colega.
     */
    avisosDoBacklogVistosEm: timestamp("avisosDoBacklogVistosEm"),
    /**
     * O que a pessoa escolheu dizer de si: disponível, ocupado, ausente.
     *
     * Só vale enquanto ela estiver de fato no sistema — quem marca "ocupado"
     * na terça esquece de voltar, e sem a conferência de `vistoEm` o rótulo
     * mentiria na sexta.
     */
    situacao: mysqlEnum("situacao", SITUACOES).default("disponivel").notNull(),
    /**
     * Quando esta conta deu sinal pela última vez.
     *
     * Diferente de `lastSignedIn`, que é a hora do login: quem entrou às sete
     * e fechou o navegador às oito continuaria "no sistema" o dia inteiro.
     * Este é gravado enquanto a pessoa usa, de dois em dois minutos.
     */
    vistoEm: timestamp("vistoEm"),
    /**
     * Quando esta conta encerrou a sessão pela última vez.
     *
     * Sem isto, quem clica em "Encerrar sessão" continuaria contando como
     * presente pelos cinco minutos da janela — e a tela diria que dá para
     * chamar alguém que já fechou o navegador. Mais recente que `vistoEm`
     * quer dizer: saiu.
     */
    saiuEm: timestamp("saiuEm"),
  },
  table => [uniqueIndex("users_email_unique").on(table.email), index("users_company_cnpj_idx").on(table.companyCnpj), index("users_company_id_idx").on(table.companyId)]
);

/**
 * Os itens dos pedidos de compra, lidos do relatório do SAP.
 *
 * Servem para a nota se conferir contra a compra que a originou: quais
 * materiais aquele pedido esperava, em que quantidade, por qual preço e para
 * qual unidade. Divergência de quantidade e de valor são dois dos motivos de
 * backlog mais comuns, e hoje só aparecem na doca.
 *
 * A chave é o par pedido + item, que é o que identifica uma linha do relatório
 * sem ambiguidade — um pedido sozinho cobre vários materiais.
 */
export const purchaseOrderItems = mysqlTable(
  "purchaseOrderItems",
  {
    id: int("id").autoincrement().primaryKey(),
    /** "Documento de compras" no relatório. Dez dígitos, como na nota. */
    purchaseOrder: varchar("purchaseOrder", { length: 20 }).notNull(),
    /** "Item": 10, 20, 30... */
    item: varchar("item", { length: 10 }).notNull(),
    /** "Material Pai": o código SAP do material. */
    sapCode: varchar("sapCode", { length: 40 }),
    description: varchar("description", { length: 255 }),
    /** O centro do SAP traduzido para o CNPJ da unidade que recebe. */
    recipientCnpj: varchar("recipientCnpj", { length: 20 }),
    supplierCode: varchar("supplierCode", { length: 40 }),
    supplierName: varchar("supplierName", { length: 255 }),
    orderedQuantity: decimal("orderedQuantity", { precision: 14, scale: 3 }),
    pendingQuantity: decimal("pendingQuantity", { precision: 14, scale: 3 }),
    unitPriceCents: int("unitPriceCents"),
    totalCents: int("totalCents"),
    documentDate: timestamp("documentDate"),
    /** Quando a última importação trouxe esta linha. */
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    /**
     * Desde quando a linha parou de vir no relatório.
     *
     * Item entregue por completo some do relatório de pendências. Apagar a
     * linha junto levaria o código SAP embora — e quem precisa dele é
     * justamente a nota atrasada, que chega depois. Some da conferência de
     * saldo, fica no cadastro.
     */
    missingSince: timestamp("missingSince"),
  },
  table => [
    uniqueIndex("purchase_order_items_unique").on(table.purchaseOrder, table.item),
    index("purchase_order_items_order_idx").on(table.purchaseOrder),
    index("purchase_order_items_sap_idx").on(table.sapCode),
  ]
);

export const passwordResetTokens = mysqlTable(
  "passwordResetTokens",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("tokenHash", { length: 128 }).notNull().unique(),
    expiresAt: datetime("expiresAt", { mode: "date" }).notNull(),
    usedAt: datetime("usedAt", { mode: "date" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("password_reset_tokens_user_idx").on(table.userId), index("password_reset_tokens_expiry_idx").on(table.expiresAt)]
);

export const appointments = mysqlTable(
  "appointments",
  {
    id: int("id").autoincrement().primaryKey(),
    supplierId: int("supplierId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serviceType: varchar("serviceType", { length: 80 }).notNull(),
    scheduledFor: datetime("scheduledFor", { mode: "date" }).notNull(),
    /**
     * A data acima nunca foi combinada com ninguém.
     *
     * A nota que entra por "recebimento sem agendamento" precisa de uma data
     * para gravar — a coluna não aceita vazio —, e o sistema põe o instante do
     * clique. Isso faz o relatório afirmar "agendada para as 10:14" sobre uma
     * carga que apareceu na doca sem data marcada, e deixa a coluna de criação
     * parecendo repetida: as duas trazem o mesmo minuto.
     *
     * Esta marca diz que aquele horário é registro, não compromisso. Some no
     * momento em que alguém de fato agenda a nota.
     */
    semAgendamento: boolean("semAgendamento").default(false).notNull(),
    notes: text("notes"),
    rejectionReason: text("rejectionReason"),
    /**
     * A categoria da recusa, da lista fechada.
     *
     * O texto acima guarda a frase que a pessoa lê; ele não serve para contar.
     * "Carga avariada — caixa violada" e "Carga avariada" são a mesma coisa
     * para quem vai medir qualidade de fornecedor, e nenhum dos dois é
     * comparável se a próxima pessoa escrever "avaria na carga".
     */
    rejectionReasonCode: varchar("rejectionReasonCode", { length: 60 }),
    source: mysqlEnum("source", appointmentSources).default("portal").notNull(),
    /**
     * Quando alguém do planejamento marcou esta nota como prioridade.
     *
     * A urgência normal vem do número do pedido: a faixa 4000 do ERP marca a
     * nota sozinha. Mas existe a entrega que o ERP não sabe que virou urgente —
     * o estoque acabou, a cirurgia foi antecipada — e aí quem sabe é o
     * planejamento. Marcar à mão não substitui a regra do pedido: soma.
     */
    urgenteMarcadoEm: datetime("urgenteMarcadoEm", { mode: "date" }),
    urgenteMarcadoPor: int("urgenteMarcadoPor"),
    /** Por que essa nota não pode esperar. Sai na tela, ao lado da marca. */
    urgenteMotivo: varchar("urgenteMotivo", { length: 255 }),
    preNoteConfirmedAt: datetime("preNoteConfirmedAt", { mode: "date" }),
    preNoteConfirmedBy: int("preNoteConfirmedBy").references(() => users.id, { onDelete: "set null" }),
    xmlStorageKey: varchar("xmlStorageKey", { length: 512 }),
    xmlUrl: varchar("xmlUrl", { length: 1024 }),
    xmlFileName: varchar("xmlFileName", { length: 255 }),
    invoiceNumber: varchar("invoiceNumber", { length: 100 }),
    invoiceAccessKey: varchar("invoiceAccessKey", { length: 80 }),
    purchaseOrder: varchar("purchaseOrder", { length: 100 }),
    invoiceSupplierName: varchar("invoiceSupplierName", { length: 255 }),
    // Remetente lido do XML. O CNPJ do login (users.companyCnpj) identifica quem
    // acessa o portal; este identifica quem emitiu a nota, que é o que o
    // relatório fiscal precisa e nem sempre é a mesma empresa.
    invoiceSupplierCnpj: varchar("invoiceSupplierCnpj", { length: 20 }),
    recipientCnpj: varchar("recipientCnpj", { length: 20 }),
    invoiceIssuedAt: datetime("invoiceIssuedAt", { mode: "date" }),
    invoiceTotalCents: int("invoiceTotalCents"),
    invoiceItemsJson: text("invoiceItemsJson"),
    invoiceVolumeCount: int("invoiceVolumeCount"),
    receivedAt: datetime("receivedAt", { mode: "date" }),
    // Número do lançamento da nota no SAP (MIRO), pedido ao concluir. É o elo
    // entre o recebimento aqui e o financeiro lá: sem ele, conferir o que já
    // foi lançado só olhando um sistema de cada vez.
    miroNumber: varchar("miroNumber", { length: 10 }),
    // Tratativa do backlog. Quando o recebimento não fecha, a nota volta para o
    // planejamento, que resolve a divergência no SAP e no HIS e registra aqui o
    // que foi feito — é esse registro que permite dizer, meses depois, como
    // aquela nota foi destravada.
    quotationNumber: varchar("quotationNumber", { length: 60 }),
    memorizedOrder: varchar("memorizedOrder", { length: 60 }),
    hisEntryDocument: varchar("hisEntryDocument", { length: 60 }),
    hisExitDocument: varchar("hisExitDocument", { length: 60 }),
    // O motivo que o Operador escreveu ao mandar a nota para o backlog. Fica na
    // própria nota, e não só no histórico, porque é a primeira coisa que o
    // planejamento precisa ler na lista, antes de abrir qualquer coisa.
    // O motivo tem duas partes: a categoria escolhida numa lista fechada, que
    // é o que dá para contar no fim do mês, e a descrição do caso, que é o que
    // a pessoa da tratativa precisa ler. As duas são exigidas.
    backlogReasonCode: varchar("backlogReasonCode", { length: 60 }),
    backlogReason: varchar("backlogReason", { length: 500 }),
    treatedAt: datetime("treatedAt", { mode: "date" }),
    treatedById: int("treatedById").references(() => users.id, { onDelete: "set null" }),
    status: mysqlEnum("status", appointmentStatuses).default("pending").notNull(),
    handledBy: int("handledBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("appointments_supplier_status_idx").on(table.supplierId, table.status),
    index("appointments_schedule_idx").on(table.scheduledFor),
    // A fila de cada aba é "status + data": sem este índice, o banco lia a
    // tabela inteira para montar 25 linhas, e o índice (supplierId, status)
    // não servia porque a busca não começa pelo fornecedor.
    index("appointments_status_schedule_idx").on(table.status, table.scheduledFor),
    // O CNPJ do emitente é como as notas são agrupadas por empresa e filtradas
    // no relatório; sem índice, cada agrupamento varria a tabela.
    index("appointments_invoice_supplier_cnpj_idx").on(table.invoiceSupplierCnpj),
    index("appointments_recipient_cnpj_idx").on(table.recipientCnpj),
    index("appointments_invoice_number_idx").on(table.invoiceNumber),
    index("appointments_source_idx").on(table.source),
  ]
);

export const appointmentStatusHistory = mysqlTable(
  "appointmentStatusHistory",
  {
    id: int("id").autoincrement().primaryKey(),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    previousStatus: mysqlEnum("previousStatus", appointmentStatuses),
    nextStatus: mysqlEnum("nextStatus", appointmentStatuses).notNull(),
    handledBy: int("handledBy").references(() => users.id, { onDelete: "set null" }),
    eventNote: text("eventNote"),
    previousScheduledFor: datetime("previousScheduledFor", { mode: "date" }),
    nextScheduledFor: datetime("nextScheduledFor", { mode: "date" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("appointment_status_history_idx").on(table.appointmentId, table.createdAt)]
);

/**
 * Observações internas de uma nota: o que a equipe registra entre si durante a
 * tratativa de um backlog ("realizado movimento complementar…").
 *
 * Fica numa tabela própria, e não junto das mensagens do fornecedor, porque
 * essas mensagens são visíveis a ele. Um esquecimento de filtro num fluxo
 * dessa outra tabela vazaria movimentação interna de SAP para fora da empresa.
 */
export const appointmentInternalNotes = mysqlTable(
  "appointmentInternalNotes",
  {
    id: int("id").autoincrement().primaryKey(),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    authorId: int("authorId").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("appointment_internal_notes_idx").on(table.appointmentId, table.createdAt)]
);

/**
 * Até onde cada pessoa já leu a conversa da tratativa de uma nota.
 *
 * O aviso da tratativa não tinha como parar de aparecer: a anotação interna é
 * lida por todo o balcão, e "lida" não cabe numa coluna da própria anotação —
 * ela seria lida por um e continuaria nova para os outros. Uma linha por pessoa
 * e por nota responde isso sem tocar no que já está gravado.
 */
/**
 * Até qual mensagem cada pessoa já leu numa nota.
 *
 * A leitura é de quem lê, e não da casa: quando um operador abre a conversa, o
 * aviso some só para ele. Uma linha por pessoa e nota.
 *
 * Guarda o número da última mensagem lida, e não a hora. Hora tem precisão de
 * segundo: uma mensagem que chega no mesmo segundo em que alguém leu parecia
 * lida e nunca aparecia. O número da mensagem cresce sempre, sem empate.
 */
export const appointmentMessageReads = mysqlTable(
  "appointmentMessageReads",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    lastReadMessageId: int("lastReadMessageId").notNull().default(0),
  },
  table => [uniqueIndex("appointment_message_reads_unq").on(table.userId, table.appointmentId)]
);

export const appointmentInternalNoteReads = mysqlTable(
  "appointmentInternalNoteReads",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("lastReadAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("appointment_internal_note_reads_unq").on(table.userId, table.appointmentId)]
);

export const appointmentSuggestions = mysqlTable(
  "appointmentSuggestions",
  {
    id: int("id").autoincrement().primaryKey(),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    supplierId: int("supplierId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    suggestedFor: datetime("suggestedFor", { mode: "date" }).notNull(),
    notes: text("notes"),
    status: mysqlEnum("status", suggestionStatuses).default("pending").notNull(),
    handledBy: int("handledBy").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    respondedAt: timestamp("respondedAt"),
  },
  table => [
    index("appointment_suggestions_appointment_idx").on(table.appointmentId, table.status),
    index("appointment_suggestions_supplier_idx").on(table.supplierId, table.createdAt),
  ]
);

export const appointmentMessages = mysqlTable(
  "appointmentMessages",
  {
    id: int("id").autoincrement().primaryKey(),
    appointmentId: int("appointmentId")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    senderId: int("senderId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    /**
     * Quando a mensagem foi apagada por quem a escreveu.
     *
     * O texto sai do banco no mesmo ato — apagar que só esconde na tela não é
     * apagar. Fica a marca de que houve mensagem ali: a conversa é o registro
     * entre a casa e o fornecedor, e um trecho que some sem deixar rastro
     * reescreve o que o outro lado já leu.
     */
    apagadaEm: timestamp("apagadaEm"),
    apagadaPor: int("apagadaPor").references(() => users.id, { onDelete: "set null" }),
    /** Quando o texto foi trocado pela última vez. É o que acende o "editada". */
    editadaEm: timestamp("editadaEm"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("appointment_messages_appointment_idx").on(table.appointmentId, table.createdAt)]
);

/**
 * O que a mensagem dizia antes de ser editada.
 *
 * A marca "editada" avisa que o texto mudou, mas não diz o que mudou — e numa
 * conversa que serve de combinado entre a casa e o fornecedor, "eu tinha
 * escrito outra coisa" precisa ter onde ser conferido. Cada edição empurra a
 * versão anterior para cá, em ordem.
 */
export const appointmentMessageVersions = mysqlTable(
  "appointmentMessageVersions",
  {
    id: int("id").autoincrement().primaryKey(),
    messageId: int("messageId")
      .notNull()
      .references(() => appointmentMessages.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    trocadaEm: timestamp("trocadaEm").defaultNow().notNull(),
  },
  table => [index("appointment_message_versions_idx").on(table.messageId, table.trocadaEm)]
);

export const attendances = mysqlTable(
  "attendances",
  {
    id: int("id").autoincrement().primaryKey(),
    protocol: varchar("protocol", { length: 32 }).notNull().unique(),
    driverName: varchar("driverName", { length: 160 }).notNull(),
    driverDocument: varchar("driverDocument", { length: 32 }),
    licensePlate: varchar("licensePlate", { length: 12 }).notNull(),
    // Um caminhão costuma trazer várias notas do mesmo motorista, então os
    // números ficam em uma lista JSON no próprio protocolo.
    invoiceNumbersJson: text("invoiceNumbersJson"),
    // Quem entrega ou de quem se coleta. Na coleta da RVD fica vazio: a
    // categoria específica já nomeia a transportadora, e repetir o nome num
    // campo obrigatório só faria o porteiro digitar o que já está na tela.
    supplierName: varchar("supplierName", { length: 160 }),
    serviceType: mysqlEnum("serviceType", attendanceServiceTypes).notNull(),
    classification: mysqlEnum("classification", attendanceClassifications).notNull(),
    classificationDetail: mysqlEnum("classificationDetail", attendanceClassificationDetails)
      .default("nao_aplicavel")
      .notNull(),
    status: mysqlEnum("status", attendanceStatuses).default("aguardando").notNull(),
    arrivalAt: timestamp("arrivalAt").defaultNow().notNull(),
    decisionAt: datetime("decisionAt", { mode: "date" }),
    // A hora em que a Portaria abriu o portão. Separada da chegada porque entre
    // as duas está a espera pela decisão da Operação, e é a diferença entre
    // elas que o histórico precisa mostrar.
    enteredAt: datetime("enteredAt", { mode: "date" }),
    releasedAt: datetime("releasedAt", { mode: "date" }),
    concludedAt: datetime("concludedAt", { mode: "date" }),
    refusalReason: text("refusalReason"),
    notes: text("notes"),
    // A doca para onde a Portaria mandou o caminhão. Opcional: nem toda entrada
    // vai para doca, e o porteiro nem sempre sabe qual na hora de abrir.
    dockNumber: int("dockNumber"),
    createdById: int("createdById")
      .notNull()
      .references(() => users.id),
    decisionById: int("decisionById").references(() => users.id, { onDelete: "set null" }),
    operatedById: int("operatedById").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("attendances_status_idx").on(table.status),
    index("attendances_service_type_idx").on(table.serviceType),
    index("attendances_arrival_at_idx").on(table.arrivalAt),
  ]
);

export const attendanceEvents = mysqlTable(
  "attendanceEvents",
  {
    id: int("id").autoincrement().primaryKey(),
    attendanceId: int("attendanceId")
      .notNull()
      .references(() => attendances.id, { onDelete: "cascade" }),
    eventType: mysqlEnum("eventType", attendanceEventTypes).notNull(),
    description: text("description"),
    performedById: int("performedById")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("attendance_events_attendance_idx").on(table.attendanceId, table.createdAt)]
);

/**
 * Cada backup que foi tentado, com o que saiu dele.
 *
 * O backup passou a rodar sozinho de madrugada, e backup automático sem
 * registro é pior que não ter: ninguém descobre que parou de funcionar até
 * precisar dele. Guardar a tentativa — inclusive a que falhou, com o erro —
 * é o que permite a tela dizer "o último backup foi hoje às 03:00" e o
 * agendador saber que hoje já rodou depois de um deploy.
 */
export const backupRuns = mysqlTable("backupRuns", {
  id: int("id").autoincrement().primaryKey(),
  /** "automatico" ou "manual": quem pediu. */
  origin: varchar("origin", { length: 20 }).notNull(),
  startedAt: timestamp("startedAt").defaultNow().notNull(),
  /** Nulo enquanto não terminou, e quando terminou falhando. */
  finishedAt: timestamp("finishedAt"),
  /** A chave no bucket, para achar o arquivo. */
  storageKey: varchar("storageKey", { length: 512 }),
  rowCount: int("rowCount"),
  sizeBytes: int("sizeBytes"),
  /** O que deu errado, quando deu. Curto: o log guarda a pilha. */
  error: varchar("error", { length: 500 }),
});

export type BackupRun = typeof backupRuns.$inferSelect;

/**
 * Os avisos automáticos que já saíram, para não saírem de novo todo dia.
 *
 * Um aviso que se repete a cada dez minutos vira ruído, e ruído é ignorado —
 * inclusive na vez em que importava. Guardar quando o último saiu é o que
 * permite avisar uma vez por dia enquanto o problema durar, em vez de
 * cento e quarenta e quatro.
 *
 * Fica numa tabela, e não na memória do processo, porque o servidor reinicia:
 * na memória, um ciclo de reinícios mandaria um e-mail a cada subida.
 */
export const systemAlerts = mysqlTable(
  "systemAlerts",
  {
    id: int("id").autoincrement().primaryKey(),
    /** Qual aviso: hoje só "backup-parado". */
    kind: varchar("kind", { length: 50 }).notNull(),
    sentAt: timestamp("sentAt").defaultNow().notNull(),
    /** O que foi dito, resumido — para quem for conferir depois. */
    detail: varchar("detail", { length: 500 }),
  },
  table => [index("system_alerts_kind_idx").on(table.kind, table.sentAt)]
);

export type SystemAlert = typeof systemAlerts.$inferSelect;

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Appointment = typeof appointments.$inferSelect;
export type InsertAppointment = typeof appointments.$inferInsert;
export type AppointmentStatusHistory = typeof appointmentStatusHistory.$inferSelect;
export type AppointmentSuggestion = typeof appointmentSuggestions.$inferSelect;
export type AppointmentMessage = typeof appointmentMessages.$inferSelect;
export type Attendance = typeof attendances.$inferSelect;
export type InsertAttendance = typeof attendances.$inferInsert;
export type AttendanceEvent = typeof attendanceEvents.$inferSelect;
export type InsertAttendanceEvent = typeof attendanceEvents.$inferInsert;

/**
 * O que quem usa o portal tem a dizer sobre ele.
 *
 * O fornecedor é quem mais esbarra nas arestas do sistema e é quem menos tem
 * por onde falar: ele não está no grupo do WhatsApp da operação nem senta ao
 * lado de ninguém daqui. O que ele faz hoje é ligar para a doca para reclamar
 * de uma tela — e a doca, que não desenvolve nada, anota num papel.
 *
 * A tela onde a pessoa estava vai junto porque "o botão não funciona" sem a
 * tela é impossível de investigar, e perguntar depois custa dois dias e um
 * e-mail.
 */
export const feedbacks = mysqlTable(
  "feedbacks",
  {
    id: int("id").autoincrement().primaryKey(),
    /** Quem escreveu. Fica nulo se a conta for apagada: o recado continua valendo. */
    userId: int("userId").references(() => users.id, { onDelete: "set null" }),
    /**
     * De 1 a 5, quando a pessoa quis dar.
     *
     * Texto só chega de quem está incomodado o bastante para escrever, e isso
     * dá uma lista de problemas sem noção do conjunto. A nota custa um clique
     * e responde a outra metade: se, no geral, melhorou.
     */
    nota: tinyint("nota"),
    mensagem: varchar("mensagem", { length: 1000 }),
    /** O endereço da tela em que a pessoa estava quando escreveu. */
    pagina: varchar("pagina", { length: 255 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    /** Quando alguém da administração deu o recado por lido. */
    lidoEm: timestamp("lidoEm"),
    lidoPor: int("lidoPor").references(() => users.id, { onDelete: "set null" }),
  },
  table => [index("feedbacks_recentes_idx").on(table.createdAt), index("feedbacks_nao_lidos_idx").on(table.lidoEm, table.createdAt)]
);

/**
 * Os aparelhos que pediram aviso de solicitação da portaria. Cada navegador
 * instalado tem o seu endpoint; o aviso vai para todos os aparelhos da equipe
 * que decide a liberação no portão.
 */
export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    endpoint: varchar("endpoint", { length: 600 }).notNull().unique(),
    p256dh: varchar("p256dh", { length: 200 }).notNull(),
    auth: varchar("auth", { length: 100 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("push_subscriptions_user_idx").on(table.userId)],
);

/**
 * Cada chave de acesso buscada no Meu Danfe, por dia.
 *
 * É o que segura o limite de buscas por dia: a busca pela chave gasta crédito
 * do Meu Danfe. A mesma chave no mesmo dia conta uma vez só — a tela pergunta
 * de novo enquanto a Receita responde, e isso não é uma busca nova.
 */
export const buscasPelaChave = mysqlTable(
  "buscas_pela_chave",
  {
    id: int("id").autoincrement().primaryKey(),
    chave: varchar("chave", { length: 50 }).notNull(),
    /** AAAA-MM-DD, no horário de Brasília. */
    dia: varchar("dia", { length: 10 }).notNull(),
    userId: int("userId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("buscas_pela_chave_chave_dia_unique").on(table.chave, table.dia), index("buscas_pela_chave_dia_idx").on(table.dia)],
);
