import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../drizzle/schema";

const mocks = vi.hoisted(() => ({
  createAppointment: vi.fn(),
  createAppointmentSuggestion: vi.fn(),
  createManualXmlAppointment: vi.fn(),
  createAppointmentMessage: vi.fn(),
  confirmAppointmentPreNote: vi.fn(),
  desfazerPreNotaDoAgendamento: vi.fn(),
  getAppointmentById: vi.fn(),
  getSuggestionById: vi.fn(),
  getUserByCompanyCnpj: vi.fn(),
  getUserByEmail: vi.fn(),
  listAppointmentHistory: vi.fn(),
  listAppointmentMessages: vi.fn(),
  mensagemPeloId: vi.fn(),
  apagarMensagem: vi.fn(),
  editarMensagem: vi.fn(),
  versoesDaMensagem: vi.fn(),
  listAppointments: vi.fn(),
  listAppointmentSuggestions: vi.fn(),
  listUnreadAppointmentMessages: vi.fn(),
  markAppointmentMessagesRead: vi.fn(),
  returnAppointmentForRescheduling: vi.fn(),
  touchUserSignIn: vi.fn(),
  updateAppointmentStatus: vi.fn(),
  treatBacklogAppointment: vi.fn(),
  rescueAppointment: vi.fn(),
  listAppointmentInternalNotes: vi.fn(),
  conversasRecentesDoBacklog: vi.fn(),
  marcarConversaDaTratativaLida: vi.fn(),
  ultimasNotasNoBacklog: vi.fn(),
  devolverParaBacklog: vi.fn(),
  corrigirMotivoDoBacklog: vi.fn(),
  linhasDeBacklogNoHistorico: vi.fn(),
  backupsDisponiveis: vi.fn(),
  backupConhecido: vi.fn(),
  listReportRows: vi.fn(),
  limparAvisos: vi.fn(),
  createAppointmentInternalNote: vi.fn(),
  createLocalUser: vi.fn(),
  deleteAppointmentById: vi.fn(),
  apagarNotaRegistrando: vi.fn(),
  scheduleAppointment: vi.fn(),
  createUnscheduledReceipt: vi.fn(),
  marcarUrgencia: vi.fn(),
  getUserById: vi.fn(),
  registrarNoHistorico: vi.fn(),
  notaJaRegistrada: vi.fn(),
  listApprovedCompanyUserIds: vi.fn(),
  entregasMarcadasNoDia: vi.fn(),
  sugestoesPendentesNoDia: vi.fn(),
  listPendingAccessRequests: vi.fn(),
  setUserAccessStatus: vi.fn(),
  createPasswordResetToken: vi.fn(),
  gravarSinalDePresenca: vi.fn().mockResolvedValue(undefined),
  marcarSaidaDoUsuario: vi.fn().mockResolvedValue(undefined),
  registrarFeedback: vi.fn().mockResolvedValue(undefined),
  listarFeedbacks: vi.fn().mockResolvedValue([]),
  notasDoPortal: vi.fn().mockResolvedValue([]),
  definirPedidoDaNota: vi.fn(),
  contarFeedbacksNaoLidos: vi.fn().mockResolvedValue(0),
  marcarFeedbackLido: vi.fn().mockResolvedValue(undefined),
  definirSituacaoDoUsuario: vi.fn(),
  registrarAvisoDoSistema: vi.fn(),
  updateUserName: vi.fn(),
  createAttendance: vi.fn(),
  decideAttendanceEntry: vi.fn(),
  executeAttendanceAction: vi.fn(),
  getAttendanceById: vi.fn(),
  listAttendanceEvents: vi.fn(),
  listAttendances: vi.fn(),
  listAttendancesInRange: vi.fn(),
  listStaffUsers: vi.fn(),
  setUserRole: vi.fn(),
}));

vi.mock("./db", () => mocks);
vi.mock("./session", () => ({
  clearRvdSession: vi.fn(),
  createRvdSession: vi.fn(),
}));
vi.mock("./_core/mailer", () => ({ isMailerConfigured: () => true, sendMail: vi.fn().mockResolvedValue(undefined) }));
vi.mock("./storage", () => ({ storagePut: vi.fn().mockResolvedValue({ key: "recebimentos-avulsos/teste.xml", url: "https://storage.example/recebimentos-avulsos/teste.xml" }), storageGetSignedUrl: vi.fn().mockResolvedValue("https://storage.example/backups/assinado?exp=1") }));

import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function user(role: User["role"], companyCnpj: string | null = null): User {
  const now = new Date();
  return { id: role === "supplier" ? 12 : 24, openId: `test-${role}`, name: "Teste", email: `${role}@example.com`, loginMethod: "test", passwordHash: null, role, companyCnpj, createdAt: now, updatedAt: now, lastSignedIn: now } as User;
}

function context(role: User["role"], companyCnpj: string | null = null): TrpcContext {
  return { user: user(role, companyCnpj), req: { protocol: "https", headers: {} } as TrpcContext["req"], res: { clearCookie: vi.fn(), cookie: vi.fn() } as unknown as TrpcContext["res"] };
}

describe("procedures de agendamento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createAppointment.mockResolvedValue({ id: 1, status: "pending" });
    // Por padrão a nota é inédita: os testes que tratam de repetição dizem o
    // contrário explicitamente.
    mocks.notaJaRegistrada.mockResolvedValue(null);
    mocks.confirmAppointmentPreNote.mockResolvedValue({ id: 1, status: "scheduled", preNoteConfirmedAt: new Date() });
    mocks.listAppointmentHistory.mockResolvedValue([]);
    mocks.listAppointmentMessages.mockResolvedValue([]);
    mocks.listAppointments.mockResolvedValue([]);
    mocks.listAppointmentSuggestions.mockResolvedValue([]);
    mocks.listApprovedCompanyUserIds.mockResolvedValue([]);
    mocks.entregasMarcadasNoDia.mockResolvedValue([]);
    mocks.sugestoesPendentesNoDia.mockResolvedValue([]);
  });

  it("permite que o fornecedor crie uma solicitação própria", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.create({ serviceType: "Consulta", scheduledFor: new Date(Date.now() + 86_400_000).toISOString(), notes: "Preferência pela manhã" });
    expect(mocks.createAppointment).toHaveBeenCalledWith(expect.objectContaining({ supplierId: 12, serviceType: "Consulta" }));
  });

  it("permite o cadastro autônomo de um fornecedor", async () => {
    mocks.getUserByEmail.mockResolvedValue(undefined);
    mocks.getUserByCompanyCnpj.mockResolvedValue(undefined);
    mocks.createLocalUser.mockResolvedValue(user("supplier"));
    const caller = appRouter.createCaller(context("supplier"));
    await caller.auth.registerSupplier({ companyName: "Fornecedor Exemplo", companyCnpj: "12.345.678/0001-99", email: "novo@fornecedor.com", password: "senha123" });
    expect(mocks.createLocalUser).toHaveBeenCalledWith(expect.objectContaining({ name: "Fornecedor Exemplo", companyName: "Fornecedor Exemplo", companyCnpj: "12345678000199", email: "novo@fornecedor.com", role: "supplier" }));
  });

  it("permite o cadastro de operador sem exigir CNPJ", async () => {
    mocks.getUserByEmail.mockResolvedValue(undefined);
    mocks.createLocalUser.mockResolvedValue(user("operator"));
    const caller = appRouter.createCaller(context("supplier"));
    await caller.auth.register({ profile: "operator", name: "Operador Exemplo", email: "novo@operador.com", password: "senha123" });
    expect(mocks.createLocalUser).toHaveBeenCalledWith(expect.objectContaining({ name: "Operador Exemplo", email: "novo@operador.com", role: "operator", companyName: undefined, companyCnpj: undefined }));
  });

  it("restringe a exclusão definitiva de nota ao Administrador", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 71, supplierId: 12, status: "received" });
    const operatorCaller = appRouter.createCaller(context("operator"));
    await expect(operatorCaller.appointments.delete({ appointmentId: 71 })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const adminCaller = appRouter.createCaller(context("admin"));
    await adminCaller.appointments.delete({ appointmentId: 71 });
    // Com registro de quem apagou: a exclusão é em cascata e definitiva, e o
    // resumo é o que sobra para achar a nota no backup depois.
    expect(mocks.apagarNotaRegistrando).toHaveBeenCalledWith(71, 24);
  });

  it("permite somente ao Administrador retornar nota recebida para novo agendamento", async () => {
    const scheduledFor = new Date("2030-09-02T13:00:00.000Z");
    mocks.getAppointmentById.mockResolvedValue({ id: 72, supplierId: 12, status: "received", scheduledFor });
    mocks.returnAppointmentForRescheduling.mockResolvedValue({ id: 72, status: "scheduled" });

    const operatorCaller = appRouter.createCaller(context("operator"));
    await expect(operatorCaller.appointments.returnForRescheduling({ appointmentId: 72 })).rejects.toMatchObject({ code: "FORBIDDEN" });

    const adminCaller = appRouter.createCaller(context("admin"));
    await adminCaller.appointments.returnForRescheduling({ appointmentId: 72 });
    expect(mocks.returnAppointmentForRescheduling).toHaveBeenCalledWith({ appointmentId: 72, previousStatus: "received", previousScheduledFor: scheduledFor, handledBy: 24 });
  });

  it("impede retorno administrativo para novo agendamento fora de Recebido ou Concluído", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 73, supplierId: 12, status: "scheduled", scheduledFor: new Date("2030-09-02T13:00:00.000Z") });
    const adminCaller = appRouter.createCaller(context("admin"));
    await expect(adminCaller.appointments.returnForRescheduling({ appointmentId: 73 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.returnAppointmentForRescheduling).not.toHaveBeenCalled();
  });

  it("provisiona o acesso de teste admin para operador e fornecedor conforme o perfil", async () => {
    mocks.getUserByEmail.mockResolvedValue(undefined);
    mocks.createLocalUser.mockResolvedValue(user("operator"));
    const operatorCaller = appRouter.createCaller(context("supplier"));
    await operatorCaller.auth.login({ email: "admin", password: "admin", profile: "operator" });
    expect(mocks.createLocalUser).toHaveBeenCalledWith(expect.objectContaining({ email: "teste.operador@rvdsaude.local", role: "admin", name: "Operador de Teste RVD Saúde" }));

    mocks.createLocalUser.mockResolvedValue(user("supplier"));
    const supplierCaller = appRouter.createCaller(context("operator"));
    await supplierCaller.auth.login({ email: "admin", password: "admin", profile: "supplier" });
    expect(mocks.createLocalUser).toHaveBeenLastCalledWith(expect.objectContaining({ email: "teste.fornecedor@rvdsaude.local", role: "supplier", companyCnpj: "00000000000000" }));
  });

  it("bloqueia a criação de solicitações pelo operador", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.create({ serviceType: "Consulta", scheduledFor: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("aplica o escopo do fornecedor ao listar agendamentos", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.list({ status: "pending" });
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.objectContaining({ supplierIds: [12], status: "pending" }));
  });

  it("mostra ao fornecedor os agendamentos dos demais logins do mesmo CNPJ", async () => {
    mocks.listApprovedCompanyUserIds.mockResolvedValue([12, 31]);
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await caller.appointments.list();
    expect(mocks.listApprovedCompanyUserIds).toHaveBeenCalledWith("06033403000113");
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.objectContaining({ supplierIds: [12, 31] }));
  });

  it("não agrupa logins sem CNPJ utilizável", async () => {
    const caller = appRouter.createCaller(context("supplier", "00000000000000"));
    await caller.appointments.list();
    expect(mocks.listApprovedCompanyUserIds).not.toHaveBeenCalled();
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.objectContaining({ supplierIds: [12] }));
  });

  it("recusa o histórico de um agendamento de outra empresa", async () => {
    mocks.listApprovedCompanyUserIds.mockResolvedValue([12, 31]);
    mocks.getAppointmentById.mockResolvedValue({ id: 5, supplierId: 99, status: "pending" });
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await expect(caller.appointments.history({ appointmentId: 5 })).rejects.toThrow(/não pode consultar o histórico/);
  });

  it("libera o histórico de um agendamento de um colega do mesmo CNPJ", async () => {
    mocks.listApprovedCompanyUserIds.mockResolvedValue([12, 31]);
    mocks.getAppointmentById.mockResolvedValue({ id: 5, supplierId: 31, status: "pending" });
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await caller.appointments.history({ appointmentId: 5 });
    expect(mocks.listAppointmentHistory).toHaveBeenCalledWith(5);
  });

  it("recusa que fornecedor e operador decidam aprovações de acesso", async () => {
    for (const role of ["supplier", "operator"] as const) {
      const caller = appRouter.createCaller(context(role));
      await expect(caller.accessRequests.decide({ userId: 31, approve: true })).rejects.toThrow();
      await expect(caller.accessRequests.listPending()).rejects.toThrow();
    }
    expect(mocks.setUserAccessStatus).not.toHaveBeenCalled();
  });

  it("permite ao admin aprovar e recusar um acesso", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await caller.accessRequests.decide({ userId: 31, approve: true });
    expect(mocks.setUserAccessStatus).toHaveBeenCalledWith({ userId: 31, accessStatus: "approved" });
    await caller.accessRequests.decide({ userId: 32, approve: false });
    expect(mocks.setUserAccessStatus).toHaveBeenCalledWith({ userId: 32, accessStatus: "rejected" });
  });

  it("impede o admin de alterar o próprio acesso", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.accessRequests.decide({ userId: 24, approve: false })).rejects.toThrow(/próprio acesso/);
    expect(mocks.setUserAccessStatus).not.toHaveBeenCalled();
  });

  it("encaminha os filtros de nota, fornecedor e CNPJ ao operador", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.list({ invoiceNumber: "987654", supplierName: "Fornecedor XML", recipientCnpj: "12.345.678/0001-99" });
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.objectContaining({ invoiceNumber: "987654", supplierName: "Fornecedor XML", recipientCnpj: "12.345.678/0001-99" }));
  });

  it("permite que o fornecedor consulte somente o histórico do próprio agendamento", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.history({ appointmentId: 1 });
    expect(mocks.listAppointmentHistory).toHaveBeenCalledWith(1);
  });

  it("permite ao fornecedor emitir o PDF de uma nota agendada", async () => {
    const scheduledFor = new Date("2030-09-01T13:37:00.000Z");
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", scheduledFor, updatedAt: scheduledFor });
    mocks.listAppointmentHistory.mockResolvedValue([{ nextStatus: "scheduled", createdAt: scheduledFor, handlerName: "Operador RVD", handlerEmail: "operador@rvdsaude.com.br" }]);
    const caller = appRouter.createCaller(context("supplier"));
    const result = await caller.appointments.receiptCertificate({ appointmentId: 1 });
    expect(result).toMatchObject({ confirmedByName: "Operador RVD", confirmedByLogin: "operador@rvdsaude.com.br", scheduledFor });
  });

  it("permite ao operador filtrar sugestões pelo agendamento no histórico de datas", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.suggestions.list({ appointmentId: 1 });
    expect(mocks.listAppointmentSuggestions).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1 }));
  });

  it("permite ao fornecedor sugerir novo horário para um item agendado", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 8, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z", notes: "Prefiro este horário" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1, supplierId: 12, notes: "Prefiro este horário" }));
  });

  it("aceita a sugestão do fornecedor num horário ocupado: a mesa decide", async () => {
    // O horário ocupado pode ser pedido pelo fornecedor. Quem confirma é a mesa.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 40, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 99, fornecedor: "Cremer" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });
  it("recusa a sugestão do fornecedor num horário que outro fornecedor já sugeriu e não foi respondido", async () => {
    // Quem sugeriu primeiro fica com o horário até a mesa responder.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "06033403000113" });
    mocks.sugestoesPendentesNoDia.mockResolvedValue([
      { supplierId: 99, suggestedFor: new Date("2030-09-02T13:00:00.000Z"), recipientCnpj: "06033403000113" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.createAppointmentSuggestion).not.toHaveBeenCalled();
  });

  it("deixa o fornecedor juntar carga no horário que já é dele", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 9, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalled();
  });

  it("recusa hora que não existe na janela de recebimento", async () => {
    // 07:00 em São Paulo: a doca ainda está fechada. É o que o campo livre
    // deixava passar.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T10:00:00.000Z" })).rejects.toThrow(/horários de recebimento/);
  });

  it("recusa a sugestão do fornecedor num sábado ou domingo", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    const caller = appRouter.createCaller(context("supplier"));
    // 2030-09-07 é sábado; 2030-09-08, domingo.
    for (const dia of ["2030-09-07", "2030-09-08"]) {
      await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: `${dia}T13:00:00.000Z` })).rejects.toThrow(/sábados e domingos/);
    }
    expect(mocks.createAppointmentSuggestion).not.toHaveBeenCalled();
  });

  it("na sexta o último horário é as 16:00", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 11, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    // 2030-09-06 é sexta. 19:00Z = 16:00 em São Paulo; 19:30Z = 16:30.
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-06T19:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-06T19:30:00.000Z" })).rejects.toThrow(/horários de recebimento/);
  });

  it("na quinta o último horário é as 17:00", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 12, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    // 2030-09-05 é quinta. 20:00Z = 17:00 em São Paulo.
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-05T20:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });

  it("não aceita horário quebrado entre os de meia em meia hora", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    const caller = appRouter.createCaller(context("supplier"));
    // 13:05Z = 10:05 em São Paulo.
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:05:00.000Z" })).rejects.toThrow(/horários de recebimento/);
  });

  it("o fornecedor que já tem horário no dia pode sugerir outro horário livre", async () => {
    // 2030-09-02 é segunda. Ele já tem a nota 5 às 10:00 (13:00Z) e sugere a 1 às 11:00 (14:00Z).
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 20, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T14:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });
  it("e pode escolher outro dia", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 21, status: "pending" });
    // Só a segunda tem entrega dele; a terça (03) vem vazia.
    mocks.entregasMarcadasNoDia.mockImplementation(async (dia: string) =>
      dia === "2030-09-02" ? [{ appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" }] : [],
    );
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-03T14:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });

  it("mover a própria nota para outro horário do mesmo dia é permitido", async () => {
    // A nota 5 é a que ele está movendo: o horário dela não o prende.
    mocks.getAppointmentById.mockResolvedValue({ id: 5, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 22, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 5, suggestedFor: "2030-09-02T14:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });

  it("outra nota dele no dia não impede de sugerir um horário livre", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 5, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 21, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
      { appointmentId: 6, quando: new Date("2030-09-02T17:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 5, suggestedFor: "2030-09-02T14:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });
  it("cada empresa tem a sua doca: o horário da Amil está livre para a RVD", async () => {
    // Outro fornecedor (99) ocupa as 10:00 (13:00Z) na doca da Amil. A nota do
    // fornecedor 12 vai para a RVD, e a doca da RVD está vazia.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "39283469000110" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 30, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 8, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 99, fornecedor: "Cremer", recipientCnpj: "06033403000113" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });

  it("o horário ocupado da própria doca também pode ser sugerido pelo fornecedor", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "39283469000110" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 41, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 8, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 99, fornecedor: "Outro da RVD", recipientCnpj: "39283469000110" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });
  it("o fornecedor com entrega da Amil pode sugerir outro horário para a RVD", async () => {
    // Ele (12) tem a nota 5 da Amil às 10:00. A nota 1 é da RVD, e as 11:00 estão livres nessa doca.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "39283469000110" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 31, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo", recipientCnpj: "06033403000113" },
    ]);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T14:00:00.000Z" });
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(2);
  });
  it("a mesa abre um segundo horário do mesmo fornecedor", async () => {
    // A regra de ficar no horário que já tem é do fornecedor; quem agenda pela
    // mesa decide com o aviso na mão.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 23, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { appointmentId: 5, quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 12, fornecedor: "Fornecedor Exemplo" },
    ]);
    const caller = appRouter.createCaller(context("admin"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T14:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledTimes(1);
  });

  it("a mesa de agendamentos marca por cima, porque ela vê o aviso antes", async () => {
    // O balcão às vezes precisa de dois caminhões na mesma hora. O servidor
    // não o impede; a tela é que pergunta se é mesmo isso.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 10, status: "pending" });
    mocks.entregasMarcadasNoDia.mockResolvedValue([
      { quando: new Date("2030-09-02T13:00:00.000Z"), supplierId: 99, fornecedor: "Cremer" },
    ]);
    const caller = appRouter.createCaller(context("admin"));
    await caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalled();
  });

  it("recusa a sugestão do fornecedor no dia do inventário", async () => {
    // Deixar sugerir um dia que o balcão vai ter de recusar só adia o
    // problema, e com uma ida e volta a mais.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "06033403000113" });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2026-11-11T13:00:00.000Z" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.createAppointmentSuggestion).not.toHaveBeenCalled();
  });

  it("o perfil de consulta lê a agenda", async () => {
    const caller = appRouter.createCaller(context("planejador_leitura"));
    await caller.appointments.list();
    expect(mocks.listAppointments).toHaveBeenCalled();
  });

  it("e é barrado em qualquer ação, pela trava do meio do caminho", async () => {
    // A trava não está rota a rota: está antes delas. É o que faz valer também
    // para a rota que alguém escrever amanhã sem lembrar deste perfil.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "pending", recipientCnpj: "43293604002120" });
    const caller = appRouter.createCaller(context("planejador_leitura"));
    await expect(caller.appointments.schedule({ appointmentId: 1, scheduledFor: "2030-09-02T13:00:00.000Z" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2030-09-02T13:00:00.000Z" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.messages.send({ appointmentId: 1, body: "oi" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.internalNotes.create({ appointmentId: 1, body: "observação" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.scheduleAppointment).not.toHaveBeenCalled();
    expect(mocks.createAppointmentSuggestion).not.toHaveBeenCalled();
    expect(mocks.createAppointmentMessage).not.toHaveBeenCalled();
    expect(mocks.createAppointmentInternalNote).not.toHaveBeenCalled();
  });

  it("mas ainda troca a própria senha e dá por visto o que leu", async () => {
    const caller = appRouter.createCaller(context("planejador_leitura"));
    await caller.internalNotes.marcarLida({ appointmentId: 1 });
    expect(mocks.marcarConversaDaTratativaLida).toHaveBeenCalled();
  });

  it("o administrador também pode propor data, sem marcá-la", async () => {
    // É a função do planejador que faltava ao perfil que responde pelo
    // sistema inteiro: marcar ele já podia; propor, não.
    mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 12, status: "pending", recipientCnpj: "43293604002120" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 10, status: "pending" });
    const caller = appRouter.createCaller(context("admin"));
    await caller.suggestions.create({ appointmentId: 3, suggestedFor: "2030-09-02T13:00:00.000Z", notes: "Melhor para a doca" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 3, notes: "Melhor para a doca" }));
  });

  it("recusa a sugestão do planejador no dia do inventário", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "pending", recipientCnpj: "06033403000113" });
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.suggestions.create({ appointmentId: 1, suggestedFor: "2026-11-13T13:00:00.000Z" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.createAppointmentSuggestion).not.toHaveBeenCalled();
  });

  it("a sugestão para a Maternidade passa nos mesmos dias", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 2, supplierId: 12, status: "scheduled", recipientCnpj: "43293604002120" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 9, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.suggestions.create({ appointmentId: 2, suggestedFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 2 }));
  });

  it("bloqueia o histórico de outro fornecedor", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 99, status: "pending" });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.history({ appointmentId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("recusa uma transição que não é permitida", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "pending" });
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.updateStatus({ appointmentId: 1, status: "completed" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("registra uma transição válida com o responsável operacional", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "pending" });
    mocks.updateAppointmentStatus.mockResolvedValue({ id: 1, status: "scheduled" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({ appointmentId: 1, status: "scheduled" });
    expect(mocks.updateAppointmentStatus).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1, status: "scheduled", previousStatus: "pending", handledBy: 24 }));
  });

  it("registra a confirmação de recebimento com o responsável operacional", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "scheduled" });
    mocks.updateAppointmentStatus.mockResolvedValue({ id: 1, status: "received", receivedAt: new Date() });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({ appointmentId: 1, status: "received" });
    expect(mocks.updateAppointmentStatus).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1, status: "received", previousStatus: "scheduled", handledBy: 24, eventNote: "Recebimento confirmado pelo operador." }));
  });

  it("permite ao operador confirmar a pré-nota e registra o responsável", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "scheduled", preNoteConfirmedAt: null });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.confirmPreNote({ appointmentId: 1 });
    expect(mocks.confirmAppointmentPreNote).toHaveBeenCalledWith({ appointmentId: 1, status: "scheduled", operatorId: 24 });
  });

  it("desfaz a confirmação de pré-nota clicada por engano", async () => {
    // O ícone fica ao lado dos outros na linha e é clicado sem querer. Sem
    // volta, a pessoa ficaria com a marca errada para sempre.
    const confirmada = new Date("2026-09-24T12:00:00.000Z");
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "scheduled", preNoteConfirmedAt: confirmada });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.desfazerPreNota({ appointmentId: 1 });
    expect(mocks.desfazerPreNotaDoAgendamento).toHaveBeenCalledWith({ appointmentId: 1, status: "scheduled", operatorId: 24 });
  });

  it("não faz nada ao desfazer uma pré-nota que não estava confirmada", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "scheduled", preNoteConfirmedAt: null });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.desfazerPreNota({ appointmentId: 1 });
    expect(mocks.desfazerPreNotaDoAgendamento).not.toHaveBeenCalled();
  });

  it("não deixa o fornecedor marcar urgência", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.marcarUrgencia({ appointmentId: 1, urgente: true })).rejects.toThrow();
    expect(mocks.marcarUrgencia).not.toHaveBeenCalled();
  });

  it("não deixa o fornecedor desfazer a pré-nota de ninguém", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.desfazerPreNota({ appointmentId: 1 })).rejects.toThrow();
    expect(mocks.desfazerPreNotaDoAgendamento).not.toHaveBeenCalled();
  });

  it("avisa o fornecedor por e-mail com o dia, a hora e o local", async () => {
    // Quem enviou a nota não fica com o portal aberto esperando a confirmação:
    // sem o aviso, só descobre a data se voltar para olhar.
    const { sendMail } = await import("./_core/mailer");
    const marcado = new Date(Date.UTC(2026, 9, 15, 17, 30, 0));
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "8511146", purchaseOrder: "4504887156", scheduledFor: marcado, recipientCnpj: null, invoiceSupplierName: "FORNECEDOR" });
    mocks.getUserById.mockResolvedValue({ id: 12, email: "fornecedor@exemplo.com" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 7, scheduledFor: marcado.toISOString() });
    // O envio não trava a resposta, então a asserção espera a fila esvaziar.
    await new Promise(resolve => setImmediate(resolve));
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "fornecedor@exemplo.com" }));
    const mensagem = (sendMail as unknown as { mock: { calls: { text: string }[][] } }).mock.calls[0][0];
    expect(mensagem.text).toContain("15/10/2026");
    expect(mensagem.text).toContain("14:30");
    expect(mensagem.text).toContain("Rua Antônio Mestriner, 194");
  });

  it("manda o aviso de agendamento também para os e-mails extras do fornecedor", async () => {
    // O login costuma ser de uma pessoa só: o comercial e a logística cadastrados
    // como e-mails de aviso ficam sabendo da data sem depender dela.
    const { sendMail } = await import("./_core/mailer");
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "1", purchaseOrder: null, scheduledFor: new Date(Date.now() + 86_400_000), recipientCnpj: null, invoiceSupplierName: null });
    mocks.getUserById.mockResolvedValue({ id: 12, role: "supplier", email: "login@fornecedor.com", emailsDeAviso: "comercial@fornecedor.com,logistica@fornecedor.com" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() });
    await new Promise(resolve => setImmediate(resolve));
    const enviados = (sendMail as unknown as { mock: { calls: { to: string }[][] } }).mock.calls.map(chamada => chamada[0].to);
    expect(enviados).toEqual(expect.arrayContaining(["login@fornecedor.com", "comercial@fornecedor.com", "logistica@fornecedor.com"]));
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("comercial@fornecedor.com") }));
  });

  it("um e-mail extra que falha não impede o aviso de chegar aos outros", async () => {
    const { sendMail } = await import("./_core/mailer");
    const envio = sendMail as unknown as { mockImplementation: (f: (entrada: { to: string }) => Promise<void>) => void; mockReset: () => void; mockResolvedValue: (v: undefined) => void };
    envio.mockImplementation(async entrada => { if (entrada.to === "errado@fornecedor.com") throw new Error("caixa inexistente"); });
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "1", purchaseOrder: null, scheduledFor: new Date(Date.now() + 86_400_000), recipientCnpj: null, invoiceSupplierName: null });
    mocks.getUserById.mockResolvedValue({ id: 12, role: "supplier", email: "login@fornecedor.com", emailsDeAviso: "errado@fornecedor.com" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() });
    await new Promise(resolve => setImmediate(resolve));
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("avisado por e-mail para login@fornecedor.com") }));
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("não entregue em errado@fornecedor.com") }));
    envio.mockReset();
    envio.mockResolvedValue(undefined);
  });

  it("não deixa uma falha de e-mail derrubar o agendamento", async () => {
    // A data já está gravada quando o aviso sai: problema no envio não pode
    // desfazer o que a doca combinou.
    const { sendMail } = await import("./_core/mailer");
    (sendMail as unknown as { mockRejectedValueOnce: (erro: Error) => void }).mockRejectedValueOnce(new Error("servidor de e-mail fora do ar"));
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "1", purchaseOrder: null, scheduledFor: new Date(), recipientCnpj: null, invoiceSupplierName: null });
    mocks.getUserById.mockResolvedValue({ id: 12, email: "fornecedor@exemplo.com" });
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() })).resolves.toBeTruthy();
    await new Promise(resolve => setImmediate(resolve));
    // A falha fica escrita no histórico da nota, para alguém poder cobrar.
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("não entregue") }));
  });

  it("não suja o histórico da nota quando o envio está desligado", async () => {
    // Envio desligado é estado do sistema, não evento da nota: a mesma linha em
    // toda nota esconderia o que de fato aconteceu com ela.
    const mailer = await import("./_core/mailer");
    const configurado = vi.spyOn(mailer, "isMailerConfigured").mockReturnValue(false);
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "1", purchaseOrder: null, scheduledFor: new Date(), recipientCnpj: null, invoiceSupplierName: null });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() });
    await new Promise(resolve => setImmediate(resolve));
    expect(mocks.registrarNoHistorico).not.toHaveBeenCalled();
    configurado.mockRestore();
  });

  it("registra quando o fornecedor não tem e-mail para avisar", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending", scheduledFor: new Date() });
    mocks.scheduleAppointment.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", invoiceNumber: "1", purchaseOrder: null, scheduledFor: new Date(), recipientCnpj: null, invoiceSupplierName: null });
    mocks.getUserById.mockResolvedValue({ id: 12, email: null });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() });
    await new Promise(resolve => setImmediate(resolve));
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("não tem e-mail") }));
  });

  it("registra as datas anterior e nova quando o operador reagenda", async () => {
    const previousScheduledFor = new Date("2030-09-01T09:00:00.000Z");
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "scheduled", scheduledFor: previousScheduledFor });
    mocks.scheduleAppointment.mockResolvedValue({ id: 1, status: "scheduled" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 1, scheduledFor: "2030-09-02T13:00:00.000Z" });
    expect(mocks.scheduleAppointment).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1, previousScheduledFor, scheduledFor: new Date("2030-09-02T13:00:00.000Z"), rescheduled: true }));
  });

  it("nenhum perfil consegue sugerir ou marcar a Maternidade no inventário de dezembro", async () => {
    // A trava vale para quem sugere e para quem marca: fornecedor, planejador e operador.
    // O relógio fica antes do inventário, senão a data de sugestão já passou.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T12:00:00.000Z"));
    try {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled", recipientCnpj: "43293604002120" });
    await expect(appRouter.createCaller(context("supplier")).suggestions.create({ appointmentId: 1, suggestedFor: "2026-12-03T13:00:00.000Z" })).rejects.toThrow(/inventário no estoque/i);
    await expect(appRouter.createCaller(context("planejador")).suggestions.create({ appointmentId: 1, suggestedFor: "2026-12-04T13:00:00.000Z" })).rejects.toThrow(/Maternidade/);
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "pending", scheduledFor: new Date("2026-11-01T09:00:00.000Z"), recipientCnpj: "43293604002120" });
    await expect(appRouter.createCaller(context("operator")).appointments.schedule({ appointmentId: 1, scheduledFor: "2026-12-05T13:00:00.000Z" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.scheduleAppointment).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("não deixa o balcão marcar o Hospital no dia do inventário", async () => {
    // O balcão é quem sabe do inventário, e é também quem tem trinta notas
    // para despachar: a data que escapa aqui vira caminhão parado no portão.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "pending", scheduledFor: new Date("2026-10-01T09:00:00.000Z"), recipientCnpj: "06033403000113" });
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.schedule({ appointmentId: 1, scheduledFor: "2026-11-12T13:00:00.000Z" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.scheduleAppointment).not.toHaveBeenCalled();
  });

  it("a Maternidade recebe normalmente nos dias do inventário do Hospital", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 2, status: "pending", scheduledFor: new Date("2026-10-01T09:00:00.000Z"), recipientCnpj: "43293604002120" });
    mocks.scheduleAppointment.mockResolvedValue({ id: 2, status: "scheduled" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 2, scheduledFor: "2026-11-12T13:00:00.000Z" });
    expect(mocks.scheduleAppointment).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 2 }));
  });

  it("confirma o agendamento e registra a sugestão aceita", async () => {
    const previousScheduledFor = new Date("2030-09-01T09:00:00.000Z");
    mocks.getAppointmentById.mockResolvedValue({ id: 1, status: "pending", scheduledFor: previousScheduledFor });
    mocks.getSuggestionById.mockResolvedValue({ id: 5, appointmentId: 1, status: "pending" });
    mocks.scheduleAppointment.mockResolvedValue({ id: 1, status: "scheduled" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.schedule({ appointmentId: 1, scheduledFor: "2030-09-02T13:00:00.000Z", acceptedSuggestionId: 5 });
    expect(mocks.scheduleAppointment).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 1, acceptedSuggestionId: 5, scheduledFor: new Date("2030-09-02T13:00:00.000Z") }));
  });

  it("permite ao operador registrar um recebimento avulso pelo XML", async () => {
    mocks.createUnscheduledReceipt.mockResolvedValue({ id: 9, status: "received" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>987654</nNF></ide><emit><xNome>Fornecedor XML</xNome></emit><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><det><prod><xProd>Recebimento avulso</xProd></prod></det></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "recebida" });
    expect(mocks.createUnscheduledReceipt).toHaveBeenCalledWith(expect.objectContaining({ operatorId: 24, invoiceNumber: "987654", invoiceSupplierName: "Fornecedor XML", recipientCnpj: "12345678000199", situacao: "recebida" }));
  });

  it("deixa registrar a nota que chegou antes do caminhão, em pendente", async () => {
    // São duas situações diferentes entrando pela mesma porta, e quem registra
    // é quem sabe qual é: carga na doca vira Recebido; nota adiantada, não.
    mocks.createUnscheduledReceipt.mockResolvedValue({ id: 10, status: "pending" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000021000000029"><ide><nNF>987655</nNF></ide><emit><xNome>Fornecedor XML</xNome></emit><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><det><prod><xProd>Nota adiantada</xProd></prod></det></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "pendente" });
    expect(mocks.createUnscheduledReceipt).toHaveBeenCalledWith(expect.objectContaining({ invoiceNumber: "987655", situacao: "pendente" }));
  });

  it("não aceita uma situação que não existe", async () => {
    const xml = Buffer.from("<NFe></NFe>").toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    // @ts-expect-error a situação é fechada de propósito: sem ela, a nota
    // entraria em qualquer fila que o navegador mandasse.
    await expect(caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "qualquer" })).rejects.toThrow();
  });

  it("recusa o mesmo XML enviado duas vezes", async () => {
    // A mesma nota entrando duas vezes vira dois recebimentos, duas
    // conferências e dois lançamentos no SAP. Desfazer depois é muito mais
    // caro do que recusar agora.
    mocks.notaJaRegistrada.mockResolvedValue({
      id: 7,
      invoiceNumber: "987654",
      invoiceSupplierName: "Fornecedor XML",
      status: "scheduled",
      source: "portal",
      createdAt: new Date("2026-09-20T12:00:00.000Z"),
      scheduledFor: new Date("2026-09-25T13:00:00.000Z"),
    });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>987654</nNF></ide><emit><xNome>Fornecedor XML</xNome></emit><dest><CNPJ>12.345.678/0001-99</CNPJ></dest></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "recebida" })).rejects.toThrow(/já está no sistema/i);
    expect(mocks.createUnscheduledReceipt).not.toHaveBeenCalled();
  });

  it("diz qual é a nota repetida e em que estado ela está", async () => {
    // Dizer só "duplicada" manda quem está com a mercadoria na mão procurar no
    // escuro.
    mocks.notaJaRegistrada.mockResolvedValue({
      id: 7,
      invoiceNumber: "987654",
      invoiceSupplierName: "Fornecedor XML",
      status: "received",
      source: "portal",
      createdAt: new Date("2026-09-20T12:00:00.000Z"),
      scheduledFor: new Date("2026-09-25T13:00:00.000Z"),
    });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>987654</nNF></ide><emit><xNome>Fornecedor XML</xNome></emit></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "recebida" })).rejects.toThrow(/NF 987654 de Fornecedor XML.*20\/09\/2026.*recebida/i);
  });

  it("não aceita pedido só de zeros no envio do fornecedor", async () => {
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: "00000000" })).rejects.toThrow(/só zeros/i);
    expect(mocks.createManualXmlAppointment).not.toHaveBeenCalled();
  });

  it("recusa também pela porta do fornecedor", async () => {
    // A trava vale para as duas entradas: o XML do fornecedor e o recebimento
    // avulso da portaria levam a mesma nota para dentro.
    mocks.notaJaRegistrada.mockResolvedValue({ id: 7, invoiceNumber: "123456", invoiceSupplierName: null, status: "pending", source: "portal", createdAt: new Date("2026-09-20T12:00:00.000Z"), scheduledFor: new Date() });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: "4504748409" })).rejects.toThrow(/já está no sistema/i);
    expect(mocks.createManualXmlAppointment).not.toHaveBeenCalled();
  });

  it("não guarda o arquivo da nota recusada", async () => {
    // Nota repetida não deve nem ocupar espaço no armazenamento.
    const { storagePut } = await import("./storage");
    mocks.notaJaRegistrada.mockResolvedValue({ id: 7, invoiceNumber: "987654", invoiceSupplierName: null, status: "scheduled", source: "portal", createdAt: new Date(), scheduledFor: new Date() });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>987654</nNF></ide></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "recebida" })).rejects.toThrow();
    expect(storagePut).not.toHaveBeenCalled();
  });

  it("permite ao fornecedor enviar XML com sugestão opcional de data e horário", async () => {
    mocks.createManualXmlAppointment.mockResolvedValue({ id: 11, status: "pending" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide><emit><xNome>Fornecedor XML</xNome></emit><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: "4504748409", suggestedFor: "2030-09-02T13:00:00.000Z", suggestionNotes: "Preferência pela manhã" });
    expect(mocks.createManualXmlAppointment).toHaveBeenCalledWith(expect.objectContaining({ supplierId: 12, purchaseOrder: "4504748409", suggestedFor: new Date("2030-09-02T13:00:00.000Z"), suggestionNotes: "Preferência pela manhã" }));
  });

  it("recusa o envio do fornecedor sem pedido de compra", async () => {
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    // Só espaço passa pelo tamanho mínimo do schema, então a checagem precisa
    // existir também depois da normalização.
    await expect(caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: "   " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.createManualXmlAppointment).not.toHaveBeenCalled();
  });

  it("recusa o envio do fornecedor quando o XML vem sem destinatário ou sem valor", async () => {
    // Nota incompleta não tem unidade nem valor para conferir na doca: não agenda.
    const semDestinatario = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>18292</nNF></ide><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>').toString("base64");
    const semValor = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>18292</nNF></ide><dest><CNPJ>12.345.678/0001-99</CNPJ></dest></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: semDestinatario, purchaseOrder: "4504748409" })).rejects.toThrow(/incompleto/i);
    await expect(caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: semValor, purchaseOrder: "4504748409" })).rejects.toThrow(/incompleto/i);
    expect(mocks.createManualXmlAppointment).not.toHaveBeenCalled();
  });

  it("grava o pedido da nota, quando o fornecedor digita o mesmo número", async () => {
    mocks.createManualXmlAppointment.mockResolvedValue({ id: 12, status: "pending" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide><det><prod><xPed>4504748409</xPed></prod></det><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: " 4504748409 " });
    expect(mocks.createManualXmlAppointment).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: "4504748409" }));
  });

  it("aceita qualquer pedido digitado pelo fornecedor, mesmo que seja diferente do da nota", async () => {
    // O fornecedor digita o pedido que tem. Só o pedido só de zeros é recusado.
    mocks.createManualXmlAppointment.mockResolvedValue({ id: 13, status: "pending" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>123456</nNF></ide><det><prod><xPed>4504748410</xPed></prod></det><dest><CNPJ>12.345.678/0001-99</CNPJ></dest><total><ICMSTot><vNF>100.00</vNF></ICMSTot></total></infNFe></NFe>').toString("base64");
    const caller = appRouter.createCaller(context("supplier"));
    await caller.appointments.createManualXml({ fileName: "nota.xml", xmlBase64: xml, purchaseOrder: "4504748409" });
    expect(mocks.createManualXmlAppointment).toHaveBeenCalledWith(expect.objectContaining({ purchaseOrder: "4504748409" }));
  });
  it("permite que o fornecedor envie uma mensagem no próprio agendamento", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.createAppointmentMessage.mockResolvedValue(17);
    const caller = appRouter.createCaller(context("supplier"));
    await caller.messages.send({ appointmentId: 1, body: "Posso antecipar a entrega?" });
    expect(mocks.createAppointmentMessage).toHaveBeenCalledWith({ appointmentId: 1, senderId: 12, body: "Posso antecipar a entrega?", senderIsOperator: false });
  });

  it("quem escreveu apaga a própria mensagem, e o texto sai do banco", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 5, appointmentId: 1, senderId: 12, body: "errei o pedido", apagadaEm: null });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.messages.apagar({ messageId: 5 });
    expect(mocks.apagarMensagem).toHaveBeenCalledWith({ messageId: 5, userId: 12 });
  });

  it("ninguém apaga a mensagem do outro — exceto o administrador", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 6, appointmentId: 1, senderId: 99, body: "do balcão", apagadaEm: null });
    const doFornecedor = appRouter.createCaller(context("supplier"));
    await expect(doFornecedor.messages.apagar({ messageId: 6 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.apagarMensagem).not.toHaveBeenCalled();

    // O administrador alcança todas porque responde pelo sistema.
    const doAdmin = appRouter.createCaller(context("admin"));
    await doAdmin.messages.apagar({ messageId: 6 });
    expect(mocks.apagarMensagem).toHaveBeenCalledWith({ messageId: 6, userId: 24 });
  });

  it("editar é só de quem escreveu — nem o administrador entra", async () => {
    // Apagar deixa um "Mensagem apagada" na tela; editar colocaria palavras na
    // boca de quem escreveu, sem nada que denuncie a troca.
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 7, appointmentId: 1, senderId: 12, body: "texto antigo", apagadaEm: null });
    const doAdmin = appRouter.createCaller(context("admin"));
    await expect(doAdmin.messages.editar({ messageId: 7, body: "outro texto" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.editarMensagem).not.toHaveBeenCalled();
  });

  it("a edição guarda o que a mensagem dizia antes", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 8, appointmentId: 1, senderId: 12, body: "chego às 8h", apagadaEm: null });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.messages.editar({ messageId: 8, body: "chego às 10h" });
    expect(mocks.editarMensagem).toHaveBeenCalledWith({ messageId: 8, textoAnterior: "chego às 8h", body: "chego às 10h" });
  });

  it("salvar sem mudar nada não acende o \"editada\"", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 9, appointmentId: 1, senderId: 12, body: "chego às 8h", apagadaEm: null });
    const caller = appRouter.createCaller(context("supplier"));
    await caller.messages.editar({ messageId: 9, body: "  chego às 8h  " });
    expect(mocks.editarMensagem).not.toHaveBeenCalled();
  });

  it("mensagem apagada não volta a ser editada", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 10, appointmentId: 1, senderId: 12, body: "", apagadaEm: new Date() });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.messages.editar({ messageId: 10, body: "ressuscitar" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("não dá para apagar nem ler versões de mensagem de outro fornecedor", async () => {
    // O acesso à nota é conferido antes de tudo: sem isso, um id sorteado
    // diria se a mensagem existe e de quem ela é.
    mocks.getAppointmentById.mockResolvedValue({ id: 2, supplierId: 99, status: "scheduled" });
    mocks.mensagemPeloId.mockResolvedValue({ id: 11, appointmentId: 2, senderId: 99, body: "sigiloso", apagadaEm: null });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.messages.apagar({ messageId: 11 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.messages.versoes({ messageId: 11 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("bloqueia o chat de um agendamento que não pertence ao fornecedor", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 99, status: "scheduled" });
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.messages.list({ appointmentId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("marca mensagens como lidas e entrega as notificações do perfil atual", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 1, supplierId: 12, status: "scheduled" });
    mocks.listUnreadAppointmentMessages.mockResolvedValue([]);
    const caller = appRouter.createCaller(context("operator"));
    await caller.messages.list({ appointmentId: 1 });
    await caller.messages.notifications();
    expect(mocks.markAppointmentMessagesRead).toHaveBeenCalledWith({ appointmentId: 1, userId: 24 });
    expect(mocks.listUnreadAppointmentMessages).toHaveBeenCalledWith({ userId: 24, isOperator: true, empresas: ["amil"] });
  });
});

describe("comprovante de entrega e os perfis de pátio", () => {
  const scheduledFor = new Date("2030-09-01T13:37:00.000Z");

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listApprovedCompanyUserIds.mockResolvedValue([]);
    mocks.listAppointmentHistory.mockResolvedValue([]);
    mocks.getAppointmentById.mockResolvedValue({
      id: 77,
      supplierId: 12,
      status: "scheduled",
      scheduledFor,
      updatedAt: scheduledFor,
      invoiceNumber: "NF-5676",
      invoiceAccessKey: "35200000000000000000000000000000000000000000",
      recipientCnpj: "12345678000199",
      invoiceTotalCents: 3977800,
    });
  });

  // O comprovante carrega os dados fiscais da nota e um token de validação
  // assinado. Portaria e Operação não participam do fluxo de agendamento e não
  // podem emiti-lo para a nota de um fornecedor qualquer.
  it("recusa a emissão pelos perfis de Portaria e Operação", async () => {
    for (const role of ["portaria", "operacao"] as const) {
      await expect(
        appRouter.createCaller(context(role)).appointments.receiptCertificate({ appointmentId: 77 })
      ).rejects.toThrow(/não pode emitir este comprovante/);
    }
  });

  it("permite a emissão pelo operador de agendamentos", async () => {
    const result = await appRouter.createCaller(context("operator")).appointments.receiptCertificate({ appointmentId: 77 });
    expect(result.appointment.invoiceNumber).toBe("NF-5676");
    expect(typeof result.validationToken).toBe("string");
  });

  it("permite a emissão pelo fornecedor dono da nota e recusa a de outro", async () => {
    const owner = { ...user("supplier"), id: 12 };
    const ownerContext = { ...context("supplier"), user: owner };
    await expect(appRouter.createCaller(ownerContext).appointments.receiptCertificate({ appointmentId: 77 })).resolves.toMatchObject({
      appointment: { invoiceNumber: "NF-5676" },
    });

    const stranger = { ...user("supplier"), id: 999 };
    const strangerContext = { ...context("supplier"), user: stranger };
    await expect(
      appRouter.createCaller(strangerContext).appointments.receiptCertificate({ appointmentId: 77 })
    ).rejects.toThrow(/não pode emitir este comprovante/);
  });

  it("mantém os perfis de pátio fora da agenda, do histórico e das mensagens", async () => {
    mocks.listAppointments.mockResolvedValue([]);
    const caller = appRouter.createCaller(context("portaria"));

    // A listagem cai no ramo escopado: o filtro leva o próprio id, que nunca é
    // o supplierId de uma nota.
    await caller.appointments.list();
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.objectContaining({ supplierIds: [24] }));

    await expect(caller.appointments.history({ appointmentId: 77 })).rejects.toThrow(/não pode consultar o histórico/);
    await expect(caller.messages.list({ appointmentId: 77 })).rejects.toThrow(/não pode acessar as mensagens/);
  });
});

describe("nome da conta", () => {
  beforeEach(() => vi.clearAllMocks());

  it("deixa a pessoa corrigir o próprio nome", async () => {
    await appRouter.createCaller(context("operator")).auth.updateName({ name: "  Kevyn Mariano  " });
    expect(mocks.updateUserName).toHaveBeenCalledWith({ userId: 24, name: "Kevyn Mariano" });
  });

  it("recusa um nome vazio", async () => {
    await expect(
      appRouter.createCaller(context("operator")).auth.updateName({ name: " " })
    ).rejects.toThrow();
    expect(mocks.updateUserName).not.toHaveBeenCalled();
  });

  // O nome é do dono da sessão: não há como alterar o de outra conta por aqui.
  it("altera apenas a conta autenticada", async () => {
    await appRouter.createCaller(context("supplier")).auth.updateName({ name: "Outro Nome" });
    expect(mocks.updateUserName).toHaveBeenCalledWith({ userId: 12, name: "Outro Nome" });
  });
});

describe("perfil planejador", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listAppointments.mockResolvedValue([]);
    mocks.listAppointmentSuggestions.mockResolvedValue([]);
    mocks.listApprovedCompanyUserIds.mockResolvedValue([]);
  });

  it("enxerga a agenda inteira, e não só o que ele mesmo enviou", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.list();
    // Sem supplierIds no filtro: o recorte por fornecedor não se aplica a ele.
    expect(mocks.listAppointments).toHaveBeenCalledWith(expect.not.objectContaining({ supplierIds: expect.anything() }));
  });

  it("sugere uma data em vez de marcá-la", async () => {
    const amanha = new Date(Date.now() + 86_400_000);
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending" });
    mocks.createAppointmentSuggestion.mockResolvedValue({ id: 3 });
    const caller = appRouter.createCaller(context("planejador"));
    await caller.suggestions.create({ appointmentId: 7, suggestedFor: amanha.toISOString() });
    // A sugestão fica no nome de quem a escreveu, como sempre foi — o que a
    // mantém fora do recorte do fornecedor até o Operador aceitar.
    expect(mocks.createAppointmentSuggestion).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 7, supplierId: 24 }));
  });

  it("não confirma o agendamento nem aceita sugestão", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "pending" });
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.schedule({ appointmentId: 7, scheduledFor: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.suggestions.accept({ suggestionId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.scheduleAppointment).not.toHaveBeenCalled();
  });

  it("não recebe, não recusa e não conclui a nota", async () => {
    // Receber é dizer que a mercadoria entrou e recusar é dizer que não entra:
    // são declarações sobre o que aconteceu na doca, de quem responde por ela.
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled" });
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "received" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "rejected" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "completed", miroNumber: "5105101642" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("não marca nem desfaz a pré-nota", async () => {
    // A pré-nota é passo do lançamento da carga recebida: fica com quem recebe.
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled", preNoteConfirmedAt: null });
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.confirmPreNote({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.appointments.desfazerPreNota({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.confirmAppointmentPreNote).not.toHaveBeenCalled();
    expect(mocks.desfazerPreNotaDoAgendamento).not.toHaveBeenCalled();
  });

  it("marca a nota como urgente, que é trabalho de quem planeja", async () => {
    // Prioridade não é andamento: não recebe, não recusa, não conclui. É dizer
    // que essa entrega não pode esperar, e quem sabe disso é o planejamento.
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "scheduled" });
    mocks.marcarUrgencia.mockResolvedValue({ id: 7 });
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.marcarUrgencia({ appointmentId: 7, urgente: true, motivo: "estoque zerado" });
    expect(mocks.marcarUrgencia).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 7, urgente: true, motivo: "estoque zerado", handledBy: 24 }));
  });

  it("resgata uma nota recusada, como a doca", async () => {
    // O planejamento cuida da fila: a nota recusada volta para a fila dele também.
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "rejected" });
    mocks.rescueAppointment.mockResolvedValue({ id: 7, status: "pending" });
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.rescue({ appointmentId: 7 });
    expect(mocks.rescueAppointment).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 7, handledBy: 24 }));
  });

  it("não deixa quem só consulta resgatar nota recusada", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "rejected" });
    const caller = appRouter.createCaller(context("planejador_leitura"));
    await expect(caller.appointments.rescue({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.rescueAppointment).not.toHaveBeenCalled();
  });

  it("continua tratando o backlog, que é o trabalho dele", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "backlog", backlogReasonCode: "divergencia_valor" });
    mocks.treatBacklogAppointment.mockResolvedValue({ id: 7, status: "completed" });
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.tratarBacklog({ appointmentId: 7, miroNumber: "5105101642" });
    expect(mocks.treatBacklogAppointment).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 7, handledBy: 24 }));
  });

  it("fica fora do pátio e do recebimento avulso", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.attendances.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.attendances.dayLog()).rejects.toMatchObject({ code: "FORBIDDEN" });
    const xml = Buffer.from('<NFe><infNFe Id="NFe35260112345678901234550010000000011000000010"><ide><nNF>1</nNF></ide></infNFe></NFe>').toString("base64");
    await expect(caller.appointments.registerUnscheduledReceipt({ fileName: "nota.xml", xmlBase64: xml, situacao: "recebida" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("não alcança a administração", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.accessRequests.listPending()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.staff.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.manutencao.gerarBackup()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});


describe("fechamento do recebimento", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppointmentById.mockResolvedValue({ id: 7, supplierId: 12, status: "received" });
    mocks.updateAppointmentStatus.mockResolvedValue({ id: 7, status: "completed" });
  });

  it("não conclui sem o número MIRO", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "completed" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("não conclui com um MIRO que não tem dez dígitos", async () => {
    const caller = appRouter.createCaller(context("operator"));
    for (const miroNumber of ["510510164", "51051016423", "51051O1642"]) {
      await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "completed", miroNumber })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("registra o MIRO no histórico junto da conclusão", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({ appointmentId: 7, status: "completed", miroNumber: " 5105101642 " });
    expect(mocks.updateAppointmentStatus).toHaveBeenCalledWith(expect.objectContaining({ miroNumber: "5105101642", eventNote: "Recebimento concluído. MIRO 5105101642." }));
  });

  it("manda para o backlog sem exigir MIRO, guardando motivo e descrição", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", backlogReasonCode: "DIVERGENCIA_QUANTIDADE", note: "Chegaram 6 de 8." });
    expect(mocks.updateAppointmentStatus).toHaveBeenCalledWith(expect.objectContaining({
      status: "backlog", miroNumber: undefined, backlogReasonCode: "DIVERGENCIA_QUANTIDADE",
      // O histórico ganha a frase inteira; a coluna da nota guarda só a
      // descrição, senão o relatório repete o rótulo duas vezes.
      eventNote: "Divergência de quantidade: Chegaram 6 de 8.",
      backlogReason: "Chegaram 6 de 8.",
    }));
  });

  it("não manda para o backlog sem motivo nem sem descrição", async () => {
    const caller = appRouter.createCaller(context("operator"));
    // Uma nota que volta sem dizer por quê só muda o problema de mesa.
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", note: "Chegaram 6 de 8." })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", backlogReasonCode: "DIVERGENCIA_QUANTIDADE" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", backlogReasonCode: "DIVERGENCIA_QUANTIDADE", note: "   " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("recusa motivo que não está na lista", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", backlogReasonCode: "INVENTADO", note: "Qualquer coisa." })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("ignora um MIRO enviado numa transição que não é a conclusão", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({ appointmentId: 7, status: "backlog", backlogReasonCode: "OUTRO", note: "Retida na conferência.", miroNumber: "5105101642" });
    expect(mocks.updateAppointmentStatus).toHaveBeenCalledWith(expect.objectContaining({ status: "backlog", miroNumber: undefined }));
  });
});

describe("tratativa do backlog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 12, status: "backlog" });
    mocks.treatBacklogAppointment.mockResolvedValue({ id: 9, status: "completed" });
  });

  it("é do planejador, e não de quem mandou a nota para o backlog", async () => {
    const operador = appRouter.createCaller(context("operator"));
    await expect(operador.appointments.tratarBacklog({ appointmentId: 9, miroNumber: "5105101642" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const fornecedor = appRouter.createCaller(context("supplier"));
    await expect(fornecedor.appointments.tratarBacklog({ appointmentId: 9, miroNumber: "5105101642" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.treatBacklogAppointment).not.toHaveBeenCalled();
  });

  it("grava os documentos e conclui a nota", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.tratarBacklog({ appointmentId: 9, miroNumber: " 5105101642 ", quotationNumber: " COT-88 ", hisEntryDocument: "0244599" });
    expect(mocks.treatBacklogAppointment).toHaveBeenCalledWith(expect.objectContaining({
      appointmentId: 9, handledBy: 24, miroNumber: "5105101642", quotationNumber: "COT-88",
      memorizedOrder: null, hisEntryDocument: "0244599", hisExitDocument: null,
      eventNote: "Backlog tratado: MIRO 5105101642, cotação COT-88, entrada HIS 0244599.",
    }));
  });

  it("não fecha a tratativa sem MIRO de dez dígitos", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.tratarBacklog({ appointmentId: 9, miroNumber: "510510" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.treatBacklogAppointment).not.toHaveBeenCalled();
  });

  it("recusa tratar uma nota que não está em backlog", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 12, status: "received" });
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.tratarBacklog({ appointmentId: 9, miroNumber: "5105101642" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("observações internas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 12, status: "backlog" });
    mocks.listAppointmentInternalNotes.mockResolvedValue([]);
    mocks.createAppointmentInternalNote.mockResolvedValue(3);
  });

  it("ficam restritas a quem trabalha a agenda", async () => {
    // São movimentações internas de SAP: o fornecedor não lê nem escreve.
    const fornecedor = appRouter.createCaller(context("supplier"));
    await expect(fornecedor.internalNotes.list({ appointmentId: 9 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(fornecedor.internalNotes.create({ appointmentId: 9, body: "teste" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const portaria = appRouter.createCaller(context("portaria"));
    await expect(portaria.internalNotes.list({ appointmentId: 9 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.createAppointmentInternalNote).not.toHaveBeenCalled();
  });

  it("o planejador e o operador escrevem nelas", async () => {
    for (const perfil of ["planejador", "operator"] as const) {
      const caller = appRouter.createCaller(context(perfil));
      await caller.internalNotes.create({ appointmentId: 9, body: "  Movimento complementar 0244599  " });
    }
    expect(mocks.createAppointmentInternalNote).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 9, body: "Movimento complementar 0244599" }));
    expect(mocks.createAppointmentInternalNote).toHaveBeenCalledTimes(2);
  });
});

describe("alcance da Portaria", () => {
  beforeEach(() => vi.clearAllMocks());

  it("não abre o histórico do portão para quem está no portão", async () => {
    const caller = appRouter.createCaller(context("portaria"));
    await expect(caller.attendances.report({ from: "2026-09-01", to: "2026-09-30" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("mantém a fila do portão, que é o trabalho dela", async () => {
    mocks.listAttendances.mockResolvedValue([]);
    const caller = appRouter.createCaller(context("portaria"));
    await expect(caller.attendances.list()).resolves.toEqual([]);
  });

  it("abre o histórico para o Operador e o Administrador", async () => {
    mocks.listAttendancesInRange.mockResolvedValue([]);
    for (const perfil of ["operator", "admin"] as const) {
      const caller = appRouter.createCaller(context(perfil));
      await expect(caller.attendances.report({ from: "2026-09-01", to: "2026-09-30" })).resolves.toEqual([]);
    }
  });
});

/*
 * A conversa da tratativa é interna: ela existe separada da conversa com o
 * fornecedor justamente porque ele não pode lê-la. Dentro de casa ela corre
 * solta — quem mandou a nota para o backlog foi o balcão, e ele precisa saber
 * no que deu.
 */
describe("o aviso da conversa do backlog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.conversasRecentesDoBacklog.mockResolvedValue([
      { id: 1, appointmentId: 7, body: "Cotação saiu.", createdAt: new Date(), authorName: "Planejamento", invoiceNumber: "324055", recipientCnpj: null },
    ]);
  });

  it("chega para o planejador", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await expect(caller.appointments.conversaDoBacklog()).resolves.toHaveLength(1);
  });

  it("chega para o administrador, que também trata o backlog", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.conversaDoBacklog()).resolves.toHaveLength(1);
  });

  it("chega para o operador: foi ele que mandou a nota para lá", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.appointments.conversaDoBacklog()).resolves.toHaveLength(1);
  });

  it("não chega para o fornecedor: ele nem enxerga esta conversa", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.conversaDoBacklog()).resolves.toEqual([]);
    expect(mocks.conversasRecentesDoBacklog).not.toHaveBeenCalled();
  });

  it("não avisa quem escreveu sobre a própria fala", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await caller.appointments.conversaDoBacklog();
    expect(mocks.conversasRecentesDoBacklog).toHaveBeenCalledWith(expect.objectContaining({ exceptoAutorId: 24 }));
  });
});

/*
 * Abrir a conversa é a leitura. Sem isso o aviso não tinha fim: clicar levava
 * até a conversa e o número continuava no sino, então ele parava de querer
 * dizer alguma coisa.
 */
describe("marcar a conversa da tratativa como lida", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("guarda a leitura no nome de quem abriu", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.internalNotes.marcarLida({ appointmentId: 7 });
    expect(mocks.marcarConversaDaTratativaLida).toHaveBeenCalledWith({ userId: 24, appointmentId: 7 });
  });

  it("o fornecedor não marca leitura de uma conversa que ele nem vê", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.internalNotes.marcarLida({ appointmentId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.marcarConversaDaTratativaLida).not.toHaveBeenCalled();
  });
});


/*
 * O sino vivia em "9+" porque somava a fila do backlog inteira — 557 notas que
 * estão lá há semanas não são novidade de ninguém. Limpar é dizer "li todos":
 * não apaga nota, nem mensagem, nem backlog.
 */
describe("limpar os avisos do sino", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("o operador limpa mensagem e tratativa, mas não o backlog: ele não trata backlog", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.messages.limparAvisos()).resolves.toEqual({ ok: true });
    expect(mocks.limparAvisos).toHaveBeenCalledWith({ userId: 24, isOperator: true, trataBacklog: false, empresas: ["amil"] });
  });

  it("o planejador limpa também o backlog, que é a fila dele", async () => {
    const caller = appRouter.createCaller(context("planejador"));
    await caller.messages.limparAvisos();
    expect(mocks.limparAvisos).toHaveBeenCalledWith({ userId: 24, isOperator: true, trataBacklog: true, empresas: ["amil"] });
  });

  it("o fornecedor limpa só as mensagens dele, e nada de backlog", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await caller.messages.limparAvisos();
    expect(mocks.limparAvisos).toHaveBeenCalledWith({ userId: 12, isOperator: false, trataBacklog: false, empresas: null });
  });
});

/*
 * O aviso de backlog não tinha onde guardar "já vi": as mesmas notas voltavam
 * toda vez que o sino abria. Agora cada pessoa tem a sua data.
 */
describe("o aviso de nota caindo no backlog", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.ultimasNotasNoBacklog.mockResolvedValue([]); });

  it("traz só o que chegou depois da última limpeza daquela pessoa", async () => {
    const quando = new Date("2026-09-30T12:00:00Z");
    const ctx = context("planejador");
    (ctx.user as unknown as { avisosDoBacklogVistosEm: Date }).avisosDoBacklogVistosEm = quando;
    await appRouter.createCaller(ctx).appointments.novosNoBacklog();
    expect(mocks.ultimasNotasNoBacklog).toHaveBeenCalledWith(10, quando, ["amil"]);
  });

  it("quem nunca limpou vê as últimas, como antes", async () => {
    await appRouter.createCaller(context("admin")).appointments.novosNoBacklog();
    // O administrador cuida das três empresas: sem corte.
    expect(mocks.ultimasNotasNoBacklog).toHaveBeenCalledWith(10, null, null);
  });

  it("o operador não recebe este aviso: quem trata o backlog é o planejamento", async () => {
    await expect(appRouter.createCaller(context("operator")).appointments.novosNoBacklog()).resolves.toEqual([]);
    expect(mocks.ultimasNotasNoBacklog).not.toHaveBeenCalled();
  });

  it("o fornecedor não recebe aviso de backlog nenhum", async () => {
    await expect(appRouter.createCaller(context("supplier")).appointments.novosNoBacklog()).resolves.toEqual([]);
    expect(mocks.ultimasNotasNoBacklog).not.toHaveBeenCalled();
  });
});

/*
 * Fechar a nota é afirmar que a divergência acabou. Quando não acabou, ela tem
 * que voltar para quem trata divergência — e não para o começo da fila, porque
 * o caminhão já veio e a carga já entrou.
 */
describe("devolver uma nota concluída ao backlog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppointmentById.mockResolvedValue({ id: 5, status: "completed", miroNumber: "5100042", invoiceNumber: "401514" });
  });

  it("o administrador devolve, com motivo e descrição", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await caller.appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO", backlogReason: "Preço do pedido mudou depois." });
    expect(mocks.devolverParaBacklog).toHaveBeenCalledWith(expect.objectContaining({
      appointmentId: 5,
      previousStatus: "completed",
      handledBy: 24,
      backlogReasonCode: "DIVERGENCIA_PRECO",
      backlogReason: "Preço do pedido mudou depois.",
    }));
  });

  it("o histórico guarda o MIRO que foi apagado", async () => {
    await appRouter.createCaller(context("admin")).appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" });
    expect(mocks.devolverParaBacklog).toHaveBeenCalledWith(expect.objectContaining({
      eventNote: expect.stringContaining("5100042"),
    }));
  });

  it("recusa um motivo que não está na lista: o filtro do planejamento não o enxergaria", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "INVENTADO" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.devolverParaBacklog).not.toHaveBeenCalled();
  });

  it("recusa nota que não está concluída", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 5, status: "received", miroNumber: null });
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.devolverParaBacklog).not.toHaveBeenCalled();
  });

  it("recusa nota que não existe", async () => {
    mocks.getAppointmentById.mockResolvedValue(null);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.voltarParaBacklog({ appointmentId: 999, backlogReasonCode: "DIVERGENCIA_PRECO" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("não é do operador nem do planejador: desfazer conclusão é do administrador", async () => {
    for (const perfil of ["operator", "planejador", "supplier"] as const) {
      const caller = appRouter.createCaller(context(perfil));
      await expect(caller.appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(mocks.devolverParaBacklog).not.toHaveBeenCalled();
  });
});

/*
 * Catorze motivos parecidos numa lista — "Divergência de quantidade" e
 * "Divergência de quantidade nota x pedido" ficam uma embaixo da outra. Errar o
 * clique é questão de tempo, e é por esse código que o fim do mês conta quantas
 * notas travaram por cada coisa.
 */
describe("corrigir o motivo de uma nota em backlog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAppointmentById.mockResolvedValue({ id: 5, status: "backlog", backlogReasonCode: "DIVERGENCIA_QUANTIDADE", invoiceNumber: "401514" });
  });

  it("troca o motivo sem mover a nota", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await caller.appointments.corrigirMotivoDoBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO", backlogReason: "É preço, não quantidade." });
    expect(mocks.corrigirMotivoDoBacklog).toHaveBeenCalledWith(expect.objectContaining({
      appointmentId: 5,
      handledBy: 24,
      backlogReasonCode: "DIVERGENCIA_PRECO",
      backlogReason: "É preço, não quantidade.",
    }));
    // Não é um envio novo ao backlog: a nota nunca saiu de lá.
    expect(mocks.devolverParaBacklog).not.toHaveBeenCalled();
    expect(mocks.updateAppointmentStatus).not.toHaveBeenCalled();
  });

  it("o histórico guarda o motivo velho e o novo", async () => {
    await appRouter.createCaller(context("admin")).appointments.corrigirMotivoDoBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" });
    const chamada = mocks.corrigirMotivoDoBacklog.mock.calls[0]![0] as { eventNote: string };
    expect(chamada.eventNote).toContain("Divergência de quantidade");
    expect(chamada.eventNote).toContain("Divergência de preço");
  });

  it("recusa motivo fora da lista", async () => {
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.corrigirMotivoDoBacklog({ appointmentId: 5, backlogReasonCode: "INVENTADO" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.corrigirMotivoDoBacklog).not.toHaveBeenCalled();
  });

  it("recusa nota que não está em backlog", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 5, status: "completed", backlogReasonCode: null });
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.corrigirMotivoDoBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.corrigirMotivoDoBacklog).not.toHaveBeenCalled();
  });

  it("só o administrador corrige: o motivo é o número do fim do mês", async () => {
    for (const perfil of ["operator", "planejador", "supplier"] as const) {
      const caller = appRouter.createCaller(context(perfil));
      await expect(caller.appointments.corrigirMotivoDoBacklog({ appointmentId: 5, backlogReasonCode: "DIVERGENCIA_PRECO" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(mocks.corrigirMotivoDoBacklog).not.toHaveBeenCalled();
  });
});

/*
 * Devolver uma nota ao backlog escreve por cima do motivo, e para o acervo
 * importado aquele campo era a única cópia do que o Agiliza disse. O histórico
 * não é sobrescrito: é de lá que dá para trazer o motivo de volta.
 */
describe("recuperar o motivo que o Agiliza tinha dado", () => {
  const linha = (codigo: string) => `Importação do histórico do Agiliza: Nota enviada ao backlog no sistema Agiliza (motivo: ${codigo}).`;
  beforeEach(() => { vi.clearAllMocks(); });

  it("traduz o código do acervo para o motivo da lista do portal", async () => {
    mocks.linhasDeBacklogNoHistorico.mockResolvedValue([linha("divergencia_preco")]);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.motivoOriginalDoBacklog({ appointmentId: 5 })).resolves.toEqual({
      codigoOriginal: "divergencia_preco",
      codigo: "DIVERGENCIA_PRECO",
      rotulo: "Divergência de preço",
      naLista: true,
    });
  });

  it("um código do acervo sem par na lista não vira 'Outro': diz o que o Agiliza disse", async () => {
    mocks.linhasDeBacklogNoHistorico.mockResolvedValue([linha("nota sem pedido")]);
    const caller = appRouter.createCaller(context("planejador"));
    const resposta = await caller.appointments.motivoOriginalDoBacklog({ appointmentId: 5 });
    expect(resposta).toMatchObject({ codigoOriginal: "nota sem pedido", codigo: "NOTA_SEM_PEDIDO", naLista: false });
  });

  it("nota que não veio do acervo não tem o que restaurar", async () => {
    mocks.linhasDeBacklogNoHistorico.mockResolvedValue(["Devolvida ao backlog pelo administrador: Divergência de preço."]);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.appointments.motivoOriginalDoBacklog({ appointmentId: 5 })).resolves.toBeNull();
  });

  it("o fornecedor não lê o histórico de backlog de nota nenhuma", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.appointments.motivoOriginalDoBacklog({ appointmentId: 5 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.linhasDeBacklogNoHistorico).not.toHaveBeenCalled();
  });
});

/*
 * Devolver ao backlog apagava em silêncio o motivo que vinha do acervo. O
 * histórico é o único lugar onde ele pode sobreviver.
 */
describe("o que a devolução ao backlog guarda do que apagou", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("escreve no histórico o motivo anterior, junto do MIRO", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 5, status: "completed", miroNumber: "5100042", backlogReasonCode: "DIVERGENCIA_PRECO" });
    await appRouter.createCaller(context("admin")).appointments.voltarParaBacklog({ appointmentId: 5, backlogReasonCode: "ERRO_SISTEMA_ERP" });
    const chamada = mocks.devolverParaBacklog.mock.calls[0]![0] as { eventNote: string };
    expect(chamada.eventNote).toContain("5100042");
    expect(chamada.eventNote).toContain("Divergência de preço");
  });
});

/*
 * O backup saía todo dia e parava no bucket. Para pegar o arquivo era preciso
 * ter conta no provedor de armazenamento — que quem administra o sistema não
 * tem. Backup que o dono não consegue baixar é metade de um backup.
 */
describe("baixar a cópia do banco", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("o administrador recebe um link assinado para a cópia", async () => {
    mocks.backupConhecido.mockResolvedValue(true);
    const caller = appRouter.createCaller(context("admin"));
    const resposta = await caller.manutencao.linkDoBackup({ chave: "backups/rvd-saude-2026-10-01-0300.json.gz" });
    expect(resposta.chave).toBe("backups/rvd-saude-2026-10-01-0300.json.gz");
    expect(resposta.url).toContain("http");
  });

  it("recusa uma chave que não é de um backup: não serve para ler o bucket inteiro", async () => {
    // Sem isto, a rota viraria um jeito de baixar XML de nota de fornecedor.
    mocks.backupConhecido.mockResolvedValue(false);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.manutencao.linkDoBackup({ chave: "notas/2026/nota-secreta.xml" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("não é de operador, planejador nem fornecedor: o arquivo é a base inteira", async () => {
    mocks.backupConhecido.mockResolvedValue(true);
    for (const perfil of ["operator", "planejador", "supplier"] as const) {
      const caller = appRouter.createCaller(context(perfil));
      await expect(caller.manutencao.linkDoBackup({ chave: "backups/x.json.gz" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.manutencao.backupsParaBaixar()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("lista só as cópias que terminaram e gravaram arquivo", async () => {
    mocks.backupsDisponiveis.mockResolvedValue([{ id: 1, origin: "automatico", storageKey: "backups/a.json.gz" }]);
    const caller = appRouter.createCaller(context("admin"));
    await expect(caller.manutencao.backupsParaBaixar()).resolves.toHaveLength(1);
    expect(mocks.backupsDisponiveis).toHaveBeenCalledWith(20);
  });
});

/*
 * O relatório sempre cortou pela data de agendamento, e os campos diziam isso.
 * Mas quem fecha o mês lê aquilo como "período do relatório": puxa setembro e
 * estranha ver outubro na coluna do último status — a nota agendada no dia 30
 * foi concluída no dia 1º, e as duas coisas são verdade. Agora a tela pergunta
 * a que data o período se aplica.
 */
describe("a que data o período do relatório se aplica", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.listReportRows.mockResolvedValue({ linhas: [], total: 0 }); });

  it("sem escolher nada, segue pelo agendamento — como sempre foi", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.reports.notas({ scheduledStart: "2026-09-01", scheduledEnd: "2026-09-30" });
    expect(mocks.listReportRows).toHaveBeenCalledWith(expect.objectContaining({ baseDaData: undefined }));
  });

  it("passa adiante a escolha de recebimento", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await caller.reports.notas({ scheduledStart: "2026-09-01", scheduledEnd: "2026-09-30", baseDaData: "recebimento" });
    expect(mocks.listReportRows).toHaveBeenCalledWith(expect.objectContaining({
      baseDaData: "recebimento", scheduledStart: "2026-09-01", scheduledEnd: "2026-09-30",
    }));
  });

  it("passa adiante a escolha de criação", async () => {
    await appRouter.createCaller(context("planejador")).reports.notas({ baseDaData: "criacao" });
    expect(mocks.listReportRows).toHaveBeenCalledWith(expect.objectContaining({ baseDaData: "criacao" }));
  });

  it("recusa uma data que a tela não oferece", async () => {
    const caller = appRouter.createCaller(context("operator"));
    await expect(caller.reports.notas({ baseDaData: "conclusao" } as never)).rejects.toBeTruthy();
    expect(mocks.listReportRows).not.toHaveBeenCalled();
  });

  it("o fornecedor não tira relatório da operação", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.reports.notas({ baseDaData: "recebimento" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.listReportRows).not.toHaveBeenCalled();
  });
});

describe("o link de redefinição gerado pelo administrador", () => {
  beforeEach(() => vi.clearAllMocks());

  // Em produção o endereço vem do APP_URL ou do cabeçalho do proxy; aqui ele
  // precisa vir de algum lugar para o link ter como ser montado.
  const contextoDoPortal = (papel: User["role"]) => {
    const base = context(papel);
    return { ...base, req: { ...base.req, headers: { host: "agendamento.exemplo.com.br", "x-forwarded-proto": "https" } } as TrpcContext["req"] };
  };

  it("devolve o link do portal e guarda só o resumo do pedido", async () => {
    // O caminho normal é o e-mail. Ele falha quando cai no spam da empresa, o
    // endereço tem erro de digitação, ou quem abria a caixa saiu — e sem isto
    // a conta ficava trancada para sempre.
    mocks.getUserById.mockResolvedValue({ id: 12, email: "vendas@fornecedor.com", role: "supplier", accessStatus: "approved" });
    const caller = appRouter.createCaller(contextoDoPortal("admin"));
    const resultado = await caller.staff.linkDeRedefinicao({ userId: 12 });

    expect(resultado.url).toMatch(/\/redefinir-senha\?token=/);
    expect(resultado.precisaAprovar).toBe(false);
    expect(mocks.createPasswordResetToken).toHaveBeenCalledWith(expect.objectContaining({ userId: 12 }));

    // O que vai para o banco é o hash, nunca o link: quem lê a tabela não pode
    // entrar na conta de ninguém.
    const guardado = mocks.createPasswordResetToken.mock.calls[0]![0] as { tokenHash: string };
    expect(resultado.url).not.toContain(guardado.tokenHash);

    // E o registro guarda quem pediu, não a credencial.
    const aviso = mocks.registrarAvisoDoSistema.mock.calls[0] as [string, string];
    expect(aviso[1]).not.toContain("token");
  });

  it("avisa quando a conta ainda não está liberada", async () => {
    // Senha nova não resolve sozinha: a conta continua barrada na entrada.
    mocks.getUserById.mockResolvedValue({ id: 13, email: "novo@fornecedor.com", role: "supplier", accessStatus: "pending" });
    const resultado = await appRouter.createCaller(contextoDoPortal("admin")).staff.linkDeRedefinicao({ userId: 13 });
    expect(resultado.precisaAprovar).toBe(true);
  });

  it("não serve para a conta de outro administrador", async () => {
    mocks.getUserById.mockResolvedValue({ id: 99, email: "outro@rvdsaude.com.br", role: "admin", accessStatus: "approved" });
    await expect(appRouter.createCaller(contextoDoPortal("admin")).staff.linkDeRedefinicao({ userId: 99 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.createPasswordResetToken).not.toHaveBeenCalled();
  });

  it("operador e fornecedor não geram link para ninguém", async () => {
    mocks.getUserById.mockResolvedValue({ id: 12, email: "vendas@fornecedor.com", role: "supplier", accessStatus: "approved" });
    for (const papel of ["operator", "supplier", "planejador", "portaria"] as const) {
      await expect(appRouter.createCaller(contextoDoPortal(papel)).staff.linkDeRedefinicao({ userId: 12 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(mocks.createPasswordResetToken).not.toHaveBeenCalled();
  });

  it("conta que não existe não gera link", async () => {
    mocks.getUserById.mockResolvedValue(undefined);
    await expect(appRouter.createCaller(contextoDoPortal("admin")).staff.linkDeRedefinicao({ userId: 404 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.createPasswordResetToken).not.toHaveBeenCalled();
  });
});

describe("o aviso de recusa para o fornecedor", () => {
  beforeEach(() => vi.clearAllMocks());

  const recusar = async (entrada: Record<string, unknown> = {}) => {
    mocks.getAppointmentById.mockResolvedValue({
      id: 9,
      supplierId: 12,
      status: "scheduled",
      invoiceNumber: "8507",
      purchaseOrder: "4000123456",
      scheduledFor: new Date(Date.UTC(2026, 9, 6, 13, 0, 0)),
      recipientCnpj: null,
      semAgendamento: false,
      ...entrada,
    });
    mocks.updateAppointmentStatus.mockResolvedValue({ id: 9, status: "rejected" });
    const caller = appRouter.createCaller(context("operator"));
    await caller.appointments.updateStatus({
      appointmentId: 9,
      status: "rejected",
      rejectionReasonCode: "DOCUMENTO_IRREGULAR",
      note: "A nota veio sem o XML.",
    });
    await new Promise(resolve => setImmediate(resolve));
  };

  it("manda o motivo, e não só o aviso de que foi recusada", async () => {
    // "Sua nota foi recusada", sozinho, obriga o fornecedor a ligar para
    // perguntar o que houve — e quem atende é a mesma doca que recusou.
    const { sendMail } = await import("./_core/mailer");
    mocks.getUserById.mockResolvedValue({ id: 12, email: "fornecedor@exemplo.com", role: "supplier" });
    await recusar();
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "fornecedor@exemplo.com" }));
    const mensagem = (sendMail as unknown as { mock: { calls: { text: string; subject: string }[][] } }).mock.calls[0]![0]!;
    expect(mensagem.subject).toContain("Documento fiscal irregular");
    expect(mensagem.text).toContain("A nota veio sem o XML.");
    expect(mensagem.text).toContain("NF 8507");
  });

  it("não deixa uma falha de e-mail desfazer a recusa", async () => {
    // A carga já foi recusada na doca quando o aviso sai.
    const { sendMail } = await import("./_core/mailer");
    (sendMail as unknown as { mockRejectedValueOnce: (erro: Error) => void }).mockRejectedValueOnce(new Error("servidor de e-mail fora do ar"));
    mocks.getUserById.mockResolvedValue({ id: 12, email: "fornecedor@exemplo.com", role: "supplier" });
    await expect(recusar()).resolves.toBeUndefined();
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("não entregue") }));
  });

  it("registra quando o fornecedor não tem e-mail", async () => {
    mocks.getUserById.mockResolvedValue({ id: 12, email: null, role: "supplier" });
    await recusar();
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("não tem e-mail") }));
  });

  it("carga que chegou sem agendamento não ganha uma data que ninguém marcou", async () => {
    // O horário gravado ali é o do clique de quem registrou o recebimento.
    const { sendMail } = await import("./_core/mailer");
    mocks.getUserById.mockResolvedValue({ id: 12, email: "fornecedor@exemplo.com", role: "supplier" });
    await recusar({ semAgendamento: true });
    const mensagem = (sendMail as unknown as { mock: { calls: { text: string }[][] } }).mock.calls[0]![0]!;
    expect(mensagem.text).not.toContain("Data que estava marcada");
  });

  it("nota lançada à mão pelo balcão não avisa a própria mesa", async () => {
    // A nota manual fica no nome de quem a lançou, que é gente de dentro:
    // o aviso iria para o operador, e não para o fornecedor.
    const { sendMail } = await import("./_core/mailer");
    mocks.getUserById.mockResolvedValue({ id: 24, email: "operador@rvdsaude.com.br", role: "operator" });
    await recusar();
    expect(sendMail).not.toHaveBeenCalled();
    expect(mocks.registrarNoHistorico).toHaveBeenCalledWith(expect.objectContaining({ eventNote: expect.stringContaining("conta de fornecedor") }));
  });

  it("mudar a nota para outro status não manda aviso de recusa", async () => {
    const { sendMail } = await import("./_core/mailer");
    mocks.getAppointmentById.mockResolvedValue({ id: 9, supplierId: 12, status: "scheduled", invoiceNumber: "8507", purchaseOrder: null, scheduledFor: new Date(), recipientCnpj: null });
    mocks.updateAppointmentStatus.mockResolvedValue({ id: 9, status: "received" });
    await appRouter.createCaller(context("operator")).appointments.updateStatus({ appointmentId: 9, status: "received" });
    await new Promise(resolve => setImmediate(resolve));
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("sair do sistema", () => {
  beforeEach(() => vi.clearAllMocks());

  it("marca a saída, para a pessoa não ficar online mais cinco minutos", async () => {
    // Sem isto, a tela diria que dá para chamar alguém que já fechou o
    // navegador — e a situação escolhida sobreviveria para a sessão seguinte.
    await appRouter.createCaller(context("operator")).auth.logout();
    expect(mocks.marcarSaidaDoUsuario).toHaveBeenCalledWith(24);
  });

  it("quem não estava logado ainda consegue sair", async () => {
    const semUsuario = { user: null, req: { protocol: "https", headers: {} }, res: { clearCookie: vi.fn(), cookie: vi.fn() } } as unknown as TrpcContext;
    await expect(appRouter.createCaller(semUsuario).auth.logout()).resolves.toEqual({ success: true });
    expect(mocks.marcarSaidaDoUsuario).not.toHaveBeenCalled();
  });
});

describe("a caixa de sugestões", () => {
  beforeEach(() => vi.clearAllMocks());

  it("qualquer conta logada manda o recado, com a tela em que estava", async () => {
    // "O botão não funciona" sem a tela é impossível de investigar, e
    // perguntar depois custa dois dias e um e-mail.
    const caller = appRouter.createCaller(context("supplier"));
    await caller.feedback.enviar({ mensagem: "Não dá para corrigir o pedido depois de enviar.", pagina: "/fornecedor" });
    expect(mocks.registrarFeedback).toHaveBeenCalledWith({ userId: 12, mensagem: "Não dá para corrigir o pedido depois de enviar.", pagina: "/fornecedor" });
  });

  it("recado curto demais não vira linha na caixa", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.feedback.enviar({ mensagem: "ok" })).rejects.toBeTruthy();
    expect(mocks.registrarFeedback).not.toHaveBeenCalled();
  });

  it("o fornecedor escreve, mas não lê a caixa dos outros", async () => {
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.feedback.lista()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.feedback.marcarLido({ feedbackId: 1, lido: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("o administrador lê e dá por lido, deixando quem leu", async () => {
    // A caixa é compartilhada: sem isso, dois leem o mesmo recado sem saber
    // que o outro já viu.
    mocks.listarFeedbacks.mockResolvedValue([]);
    mocks.contarFeedbacksNaoLidos.mockResolvedValue(0);
    const caller = appRouter.createCaller(context("admin"));
    await caller.feedback.lista();
    await caller.feedback.marcarLido({ feedbackId: 7, lido: true });
    expect(mocks.marcarFeedbackLido).toHaveBeenCalledWith({ feedbackId: 7, adminId: 24, lido: true });
  });

  it("o limite por hora chega na tela como frase, e não como erro cru", async () => {
    mocks.registrarFeedback.mockRejectedValueOnce(new Error("Você já mandou vários recados na última hora. Aguarde um pouco para mandar outro."));
    const caller = appRouter.createCaller(context("supplier"));
    await expect(caller.feedback.enviar({ mensagem: "mais uma ideia para o portal" })).rejects.toMatchObject({ message: expect.stringContaining("Aguarde") });
  });
});

describe("a nota dada ao portal", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a nota sozinha já é um recado", async () => {
    // É o clique de quem não ia escrever nada.
    await appRouter.createCaller(context("supplier")).feedback.enviar({ nota: 5 });
    expect(mocks.registrarFeedback).toHaveBeenCalledWith(expect.objectContaining({ nota: 5, mensagem: undefined }));
  });

  it("sem nota e sem texto não entra", async () => {
    await expect(appRouter.createCaller(context("supplier")).feedback.enviar({})).rejects.toBeTruthy();
    await expect(appRouter.createCaller(context("supplier")).feedback.enviar({ mensagem: "oi" })).rejects.toBeTruthy();
    expect(mocks.registrarFeedback).not.toHaveBeenCalled();
  });

  it("nota fora da faixa é recusada antes de chegar ao banco", async () => {
    for (const nota of [0, 6, 50]) {
      await expect(appRouter.createCaller(context("supplier")).feedback.enviar({ nota })).rejects.toBeTruthy();
    }
    expect(mocks.registrarFeedback).not.toHaveBeenCalled();
  });

  it("a mesa de agendamento vê a média, mas não os recados nominais", async () => {
    // Quem cuida da operação precisa saber se o portal está agradando; ler
    // reclamação com nome é outra conversa.
    mocks.notasDoPortal.mockResolvedValue([5, 4, 4]);
    const planejador = appRouter.createCaller(context("planejador"));
    await expect(planejador.feedback.nota()).resolves.toMatchObject({ media: 4.3, total: 3 });
    await expect(planejador.feedback.lista()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("o fornecedor não vê a média de ninguém", async () => {
    await expect(appRouter.createCaller(context("supplier")).feedback.nota()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("o fornecedor corrigindo o pedido de compra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listApprovedCompanyUserIds.mockResolvedValue([12]);
    mocks.definirPedidoDaNota.mockResolvedValue({ id: 3, purchaseOrder: "4504748409" });
  });

  it("corrige enquanto a nota ainda não foi agendada", async () => {
    // Digitar o pedido errado no envio é o erro mais comum do portal, e até
    // aqui só tinha conserto por telefone, com a nota parada no meio.
    mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 12, status: "pending", purchaseOrder: "4504748400" });
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await caller.appointments.definirPedido({ appointmentId: 3, purchaseOrders: ["4504748409"] });
    expect(mocks.definirPedidoDaNota).toHaveBeenCalledWith(expect.objectContaining({ appointmentId: 3, purchaseOrder: "4504748409", anterior: "4504748400", handledBy: 12 }));
  });

  it("depois de agendada, não: a doca confere a carga contra esse número", async () => {
    for (const status of ["scheduled", "received", "completed"]) {
      mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 12, status, purchaseOrder: "4504748400" });
      const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
      await expect(caller.appointments.definirPedido({ appointmentId: 3, purchaseOrders: ["4504748409"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(mocks.definirPedidoDaNota).not.toHaveBeenCalled();
  });

  it("não mexe na nota de outra empresa", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 77, status: "pending", purchaseOrder: null });
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await expect(caller.appointments.definirPedido({ appointmentId: 3, purchaseOrders: ["4504748409"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.definirPedidoDaNota).not.toHaveBeenCalled();
  });

  it("pedido curto continua recusado, venha de quem vier", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 12, status: "pending", purchaseOrder: null });
    const caller = appRouter.createCaller(context("supplier", "06.033.403/0001-13"));
    await expect(caller.appointments.definirPedido({ appointmentId: 3, purchaseOrders: ["45047"] })).rejects.toMatchObject({ message: expect.stringContaining("10 dígitos") });
  });

  it("a mesa continua corrigindo em qualquer status", async () => {
    mocks.getAppointmentById.mockResolvedValue({ id: 3, supplierId: 12, status: "received", purchaseOrder: null });
    await appRouter.createCaller(context("operator")).appointments.definirPedido({ appointmentId: 3, purchaseOrders: ["4504748409"] });
    expect(mocks.definirPedidoDaNota).toHaveBeenCalled();
  });
});
