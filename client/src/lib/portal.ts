import { ehCargoDeMesa, lerEmpresas, nomeCurtoDaEmpresa } from "@shared/empresas";

export type PortalRole = "admin" | "operator" | "supplier" | "portaria" | "operacao" | "planejador" | "planejador_leitura";
export type PortalStatus = "pending" | "scheduled" | "received" | "completed" | "backlog" | "rejected";

export const statusCopy: Record<PortalStatus, string> = {
  pending: "Pendente",
  scheduled: "Agendado",
  received: "Recebido",
  completed: "Concluído",
  backlog: "Backlog",
  rejected: "Rejeitado",
};

export type PortalSource = "portal" | "manual_xml" | "importado" | "servico";

/**
 * A procedência aparece logo abaixo do número da nota. O histórico importado
 * precisa de rótulo próprio: são notas que nunca passaram pelo portal — vieram
 * do acervo do sistema antigo — e chamá-las de "Portal" faria o operador
 * procurar uma conversa, um XML e um fornecedor logado que não existem.
 */
export const sourceCopy: Record<PortalSource, string> = {
  portal: "Portal",
  manual_xml: "XML",
  importado: "Importado",
  servico: "Serviço",
};

export const roleLabel: Record<PortalRole, string> = {
  admin: "Administrador",
  operator: "Operador",
  supplier: "Fornecedor",
  portaria: "Portaria",
  operacao: "Operação",
  planejador: "Planejador",
  // Só olha, e vale em qualquer empresa: o nome não a prende ao planejador.
  planejador_leitura: "Consulta",
};

/**
 * O cargo com a empresa que ele atende: "Operador · RVD Saúde".
 *
 * Só os cargos de mesa têm empresa. O administrador cuida das três e o
 * fornecedor não pertence a nenhuma — para eles o rótulo é o cargo puro.
 */
export function rotuloDoCargo(role: PortalRole, empresasOperadas?: string | null) {
  if (!ehCargoDeMesa(role)) return roleLabel[role];
  return `${roleLabel[role]} · ${lerEmpresas(empresasOperadas).map(nomeCurtoDaEmpresa).join(" + ")}`;
}

export function isPortalOperator(role: PortalRole) {
  return role === "operator" || role === "admin";
}

/** Quem resgata nota recusada: a doca e o planejamento. */
export function isPortalResgatador(role: PortalRole) {
  return isPortalOperator(role) || role === "planejador";
}

/**
 * A mesa de agendamentos: painel, lista de notas, calendário e relatórios. O
 * planejador entra aqui junto com o Operador — a diferença aparece na hora de
 * marcar a data, que continua sendo dele.
 */
export function isPortalSchedulingDesk(role: PortalRole) {
  return isPortalOperator(role) || role === "planejador" || ehSomenteConsulta(role);
}

/** Quem planeja propõe a data; quem opera confirma. */
export function isPortalPlanner(role: PortalRole) {
  return role === "planejador";
}

/**
 * O acesso que só olha.
 *
 * Enxerga as mesmas telas do planejador e não age em nenhuma: os botões sequer
 * aparecem. O servidor recusa qualquer ação dele de qualquer jeito — esconder
 * é para a tela não oferecer o que vai ser negado.
 */
export function ehSomenteConsulta(role: PortalRole) {
  return role === "planejador_leitura";
}

/**
 * Quem pode propor uma data sem marcá-la.
 *
 * O planejador por ofício, e o administrador porque responde pelo sistema
 * inteiro — em equipe pequena é ele quem cobre o planejamento. Para o
 * administrador é a ação a mais: ele continua podendo marcar direto, e propor
 * é o caminho mais brando, para a data passar pelo aceite de quem opera.
 */
export function podeSugerirData(role: PortalRole) {
  return isPortalPlanner(role) || isPortalAdmin(role);
}

/** Quem pode escrever na conversa — da nota e da tratativa. */
export function podeEscreverNaConversa(role: PortalRole) {
  return !ehSomenteConsulta(role);
}

/**
 * A nota ainda aceita proposta de data?
 *
 * Só enquanto a data é assunto: depois que a carga chega, propor dia é falar
 * de uma coisa que já aconteceu. Espelha a mesma regra do servidor, que é
 * quem de fato recusa.
 */
export function podeReceberSugestao(status: PortalStatus) {
  return status === "pending" || status === "scheduled" || status === "backlog";
}

/**
 * Quem trata o backlog. É do planejamento: o Operador é quem manda a nota para
 * lá, ao constatar que o recebimento não fechou. O administrador entra porque
 * responde pelo sistema inteiro.
 */
export function canTreatBacklogPortal(role: PortalRole) {
  return role === "planejador" || role === "admin" || ehSomenteConsulta(role);
}

export function isPortalAdmin(role: PortalRole) {
  return role === "admin";
}

/** Quem registra chegadas e decide a entrada no portão. */
export function isPortalGate(role: PortalRole) {
  return role === "portaria" || role === "admin";
}

/**
 * Quem autoriza o recebimento e conduz a carga na doca. É a mesma pessoa que
 * cuida da agenda: quem combina a entrega é quem a recebe. O perfil "operacao"
 * continua valendo para as contas que já existem com ele.
 */
export function isPortalYard(role: PortalRole) {
  return role === "operacao" || role === "operator" || role === "admin";
}

/**
 * Cada perfil enxerga o seu posto de trabalho. O pátio é da Portaria e da
 * Operação; quem cuida de agendamentos não entra ali, e o fornecedor nunca.
 * O administrador responde pelo sistema todo e é o único que vê tudo.
 */
export function canSeeAttendances(role: PortalRole) {
  return role !== "supplier" && role !== "planejador";
}

/**
 * Quem consulta o histórico do portão.
 *
 * Portaria e Operação têm uma tela cada, de propósito: quem está no portão ou
 * na doca trabalha o turno ali e não navega pelo sistema no meio do serviço.
 * O acervo é de quem responde pelo conjunto.
 */
export function canSeeGateHistory(role: PortalRole) {
  return role === "operator" || role === "admin";
}

/** A tela em que cada perfil começa depois de entrar. */
export function homePathFor(role: PortalRole) {
  if (role === "supplier") return "/fornecedor";
  if (role === "portaria") return "/portaria";
  if (role === "operacao") return "/operacao";
  return "/operador/dashboard";
}

export function formatAppointmentDate(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function getAppointmentMomentForDisplay(input: { status: PortalStatus; scheduledFor: Date | string; receivedAt?: Date | string | null }) {
  return input.status === "received" && input.receivedAt ? input.receivedAt : input.scheduledFor;
}

export function hasConfirmedAppointmentMoment(status: PortalStatus) {
  return status === "scheduled" || status === "received" || status === "completed";
}

/** Renders a CNPJ as 00.000.000/0000-00, leaving anything unexpected as-is. */
export function formatCnpj(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14) return value;
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}
