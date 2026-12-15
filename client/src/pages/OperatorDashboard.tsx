import AvisoDeParada from "@/components/AvisoDeParada";
import { motivoDaRecusa, paradaDaUnidade, paradaNoDia } from "@shared/paradaDoEstoque";
import { SegmentedControl } from "@/components/PortalKit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { getAppointmentMomentForDisplay, hasConfirmedAppointmentMoment, type PortalStatus, formatAppointmentDate, sourceCopy, statusCopy, homePathFor, isPortalAdmin, isPortalOperator, isPortalResgatador, isPortalSchedulingDesk, type PortalRole, podeSugerirData, podeReceberSugestao, ehSomenteConsulta } from "@/lib/portal";
import { formatSaoPauloDateKey } from "@shared/dateFilters";
import { cnpjsDoDestinatario, rotuloDoDestinatario } from "@shared/recipients";
import SeletorDeDestinatario from "../components/SeletorDeDestinatario";
import { pedidoEhUrgente, pedidosDaNota } from "@shared/purchaseOrders";
import { MOTIVOS_DE_RECUSA, recusaExigeDescricao, textoDaRecusa } from "@shared/motivosDeRecusa";
import { MIRO_DIGITS, normalizeMiroNumber } from "@shared/miro";
import { recursosDaNota } from "@shared/empresas";
import { numerosDasPaginas } from "@/lib/paginacao";
import UrgenciaBadge from "../components/UrgenciaBadge";
import { MOTIVOS_DE_BACKLOG, passouPeloBacklog, rotuloDoMotivo } from "@shared/backlogReasons";
import SeletorDeHorario from "@/components/SeletorDeHorario";
import { compararSugestoes, ehDoPlanejamento, sugestaoPrioritaria } from "@shared/prioridadeDaSugestao";
import { XCircle, AlertTriangle, MoreHorizontal, MessagesSquare, CalendarClock, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronUp, ChevronsUpDown, ClipboardCheck, FileText, Filter, Grid2X2, MessageSquare, Paperclip, RefreshCw, ScrollText, RotateCcw, Search, Undo2, X, Wrench} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import AppointmentDateHistoryDialog from "../components/AppointmentDateHistoryDialog";
import AppointmentChatDialog, { type ChatAppointment } from "../components/AppointmentChatDialog";
import NotaDeServicoDialog from "../components/NotaDeServicoDialog";
import ConversaDoBacklogDialog from "../components/ConversaDoBacklogDialog";
import { DocumentosDaNota } from "../components/BotaoDanfe";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import CorrigirMotivoDoBacklogDialog from "../components/CorrigirMotivoDoBacklogDialog";
import AppointmentDetailsDialog, { type AppointmentDetail } from "../components/AppointmentDetailsDialog";
import LoadingTruck from "../components/LoadingTruck";
import UnscheduledReceiptDialog from "../components/UnscheduledReceiptDialog";
import PortalLayout from "./PortalLayout";
import { useEmpresaDoUsuario } from "@/lib/empresaDoUsuario";

type Appointment = AppointmentDetail;
type StatusTab = "all" | PortalStatus;

const tabs: { id: StatusTab; label: string; icon: typeof Grid2X2 }[] = [
  { id: "all", label: "Todos", icon: Grid2X2 }, { id: "pending", label: "Pendente", icon: RotateCcw }, { id: "scheduled", label: "Agendado", icon: CalendarDays }, { id: "received", label: "Recebido", icon: ClipboardCheck }, { id: "completed", label: "Concluído", icon: CheckCircle2 }, { id: "backlog", label: "Backlog", icon: AlertTriangle }, { id: "rejected", label: "Rejeitado", icon: X },
];
/**
 * Abas que mostram a quantidade na bolinha.
 *
 * São as filas que alguém precisa trabalhar: o que espera confirmação, o que
 * foi agendado, o que chegou e ainda não foi lançado, e o que travou. "Todos",
 * "Concluído" e "Rejeitado" ficam de fora porque contam histórico, não fila.
 */
const CONTADOR_NA_ABA = new Set<StatusTab>(["pending", "scheduled", "received", "backlog"]);

const statusStyle: Record<PortalStatus, string> = { pending: "bg-rvd-blue-pale text-rvd-plum", scheduled: "bg-rvd-plum-pale text-rvd-plum", received: "bg-rvd-lilac-blue text-rvd-plum", completed: "bg-rvd-blue text-rvd-plum", backlog: "bg-rvd-plum-pale text-rvd-plum", rejected: "bg-rvd-lilac-blue text-rvd-plum" };

function todayValue() { return formatSaoPauloDateKey(); }
function tomorrowValue() { const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); return formatSaoPauloDateKey(tomorrow); }
function datePart(value: Date | string) { return new Date(value).toLocaleDateString("en-CA"); }

/** Quantas notas cabem numa página da tabela. */
const POR_PAGINA = 25;


export default function OperatorDashboard() {
  const [location, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const auth = trpc.auth.me.useQuery();
  // A RVD e a LLT não têm backlog: a aba sai junto, em vez de mostrar uma fila
  // que nunca terá nota.
  const { recursos: recursosDaEmpresa } = useEmpresaDoUsuario();
  // O Dashboard abre a lista já filtrada: "?status=pending" cai direto na aba.
  const [activeStatus, setActiveStatus] = useState<StatusTab>(() => {
    const doLink = new URLSearchParams(window.location.search).get("status");
    return tabs.some(tab => tab.id === doLink) ? (doLink as StatusTab) : "all";
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [date, setDate] = useState("");
  const [dailyFilterDate, setDailyFilterDate] = useState<string | null>(null);
  const [tomorrowFilterDate, setTomorrowFilterDate] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [recipientCnpj, setRecipientCnpj] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [purchaseOrder, setPurchaseOrder] = useState("");
  const [sapCode, setSapCode] = useState("");
  const [supplierCnpj, setSupplierCnpj] = useState("");
  const [itemCountOperator, setItemCountOperator] = useState<">=" | "<=" | "=">(">=");
  const [itemCount, setItemCount] = useState("");
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [preNote, setPreNote] = useState<"all" | "done" | "pending">("all");
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [details, setDetails] = useState<Appointment | null>(null);
  const [dateHistory, setDateHistory] = useState<Appointment | null>(null);
  const [preNoteTarget, setPreNoteTarget] = useState<Appointment | null>(null);
  // O clique errado no ícone de pré-nota não tinha volta. Agora tem.
  const [desfazerPreNota, setDesfazerPreNota] = useState<Appointment | null>(null);
  // A conversa é aberta por uma linha da lista ou por link direto, e o que
  // ela precisa cabe em quatro campos.
  const [chatTarget, setChatTarget] = useState<ChatAppointment | null>(null);
  const [tratativa, setTratativa] = useState<{ id: number; invoiceNumber: string | null; status: string } | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(() => new URLSearchParams(window.location.search).get("modal") === "receipt");
  const [scheduleDate, setScheduleDate] = useState(todayValue());
  const [scheduleTime, setScheduleTime] = useState("09:00");
  const [acceptedSuggestionId, setAcceptedSuggestionId] = useState<number | undefined>();
  const [finalizeTarget, setFinalizeTarget] = useState<Appointment | null>(null);
  const [finalizeMode, setFinalizeMode] = useState<"sucesso" | "problema">("sucesso");
  const [miro, setMiro] = useState("");
  const [finalizeNote, setFinalizeNote] = useState("");
  const [finalizeReason, setFinalizeReason] = useState("");
  const [suggestTarget, setSuggestTarget] = useState<Appointment | null>(null);
  const [suggestUrgente, setSuggestUrgente] = useState(false);
  const [suggestMotivoUrgencia, setSuggestMotivoUrgencia] = useState("");
  const [suggestDate, setSuggestDate] = useState("");
  const [suggestTime, setSuggestTime] = useState("");
  const [suggestNotes, setSuggestNotes] = useState("");
  const logout = trpc.auth.logout.useMutation({ onSuccess: () => setLocation("/") });
  // A tabela mostra um punhado de linhas por vez. Sem teto, cada abertura
  // trazia as milhares de notas do acervo para exibir as primeiras cinquenta.
  const [pagina, setPagina] = useState(1);
  // Por qual coluna a lista está ordenada. Vazio é a ordem natural da agenda:
  // o dia mais próximo primeiro, urgência na frente dentro do dia.
  const [ordenarPor, setOrdenarPor] = useState<ColunaOrdenavel | "">("");
  const [ordem, setOrdem] = useState<"asc" | "desc">("asc");
  const ordenarPela = (coluna: ColunaOrdenavel) => {
    // Clicar de novo inverte; clicar uma terceira vez devolve a ordem da
    // agenda, para não ficar preso numa ordenação que já não serve.
    if (ordenarPor !== coluna) { setOrdenarPor(coluna); setOrdem("asc"); }
    else if (ordem === "asc") setOrdem("desc");
    else setOrdenarPor("");
    setPagina(1);
  };
  // A aba de serviço filtra por origem, e não por status: são as notas que
  // entram sem XML, registradas pela operação.
  const [somenteServico, setSomenteServico] = useState(false);
  const [notaDeServicoAberta, setNotaDeServicoAberta] = useState(false);
  // Receber é irreversível para quem não é administrador: a nota sai da agenda
  // e entra na fila de lançamento. Por isso passa por uma confirmação.
  const [confirmarRecebimento, setConfirmarRecebimento] = useState<Appointment | null>(null);
  const [voltarParaPendente, setVoltarParaPendente] = useState<Appointment | null>(null);
  // Nota fechada antes da hora: volta para a mesa do planejamento, com motivo.
  const [voltarParaBacklog, setVoltarParaBacklog] = useState<Appointment | null>(null);
  // Catorze motivos parecidos numa lista: errar o clique é questão de tempo.
  const [corrigirMotivo, setCorrigirMotivo] = useState<Appointment | null>(null);
  // Rejeitar encosta no "Agendar", que é o botão mais clicado da tela: aqui a
  // recusa passa por uma pergunta antes, diferente da nota já agendada.
  const [rejeitarPendente, setRejeitarPendente] = useState<Appointment | null>(null);
  // "Data inicial/final" é intervalo; "Hoje" e "Amanhã" continuam sendo um dia
  // só, por isso vão num campo separado em vez de virar um intervalo de um dia.
  /**
   * Alguém está procurando uma nota, e não folheando a fila.
   *
   * A aba "Todos" esconde o backlog de propósito: a fila do dia não é lugar
   * para nota que está em tratativa. Mas quando se digita um número de nota,
   * esconder vira mentira — quem procura conclui que a nota não existe, e vai
   * atrás de reimportar o que já está lá dentro. Procurando, procura em tudo.
   */
  const buscando = Boolean(
    invoiceNumber.trim() ||
      supplierName.trim() ||
      purchaseOrder.trim() ||
      sapCode.trim() ||
      supplierCnpj.trim() ||
      recipientCnpj ||
      itemCount.trim() ||
      date ||
      dateEnd ||
      dailyFilterDate ||
      tomorrowFilterDate ||
      onlyUrgent ||
      somenteServico ||
      preNote !== "all",
  );
  /** Procurando um documento específico, e não lendo a fila. */
  const procurandoDocumento = Boolean(invoiceNumber.trim() || purchaseOrder.trim() || sapCode.trim());
  const listInput = useMemo(() => ({
    limit: POR_PAGINA,
    offset: (pagina - 1) * POR_PAGINA,
    source: somenteServico ? ("servico" as const) : undefined,
    // Sem o filtro de Serviço ligado, a lista é a das notas de produto: serviço
    // não tem carga, não ocupa doca e só atrapalhava a leitura da fila de
    // recebimento.
    //
    // A exceção é procurar por um número — nota, pedido ou código SAP. Quem
    // tem um número na mão quer aquela nota, seja ela do tipo que for, e
    // esconder vira mentira: a pessoa conclui que a nota não existe. Filtrar
    // por data ou destinatário não conta: ali ainda se está lendo a fila.
    excluirServico: !somenteServico && !procurandoDocumento,
    date: dailyFilterDate || tomorrowFilterDate || undefined,
    dateStart: date || undefined,
    dateEnd: dateEnd || undefined,
    status: activeStatus === "all" ? undefined : activeStatus,
    excludeBacklog: activeStatus === "all" && !buscando,
    ordenarPor: ordenarPor || undefined,
    ordem: ordenarPor ? ordem : undefined,
    invoiceNumber: invoiceNumber || undefined,
    supplierName: supplierName || undefined,
    recipientCnpjs: cnpjsDoDestinatario(recipientCnpj),
    purchaseOrder: purchaseOrder.trim() || undefined,
    sapCode: sapCode.trim() || undefined,
    supplierCnpj: supplierCnpj.trim() || undefined,
    itemCountOperator: itemCount.trim() ? itemCountOperator : undefined,
    itemCount: itemCount.trim() ? Number(itemCount) : undefined,
    onlyUrgent: onlyUrgent || undefined,
    preNote: preNote === "all" ? undefined : preNote,
  }), [activeStatus, buscando, procurandoDocumento, dailyFilterDate, date, dateEnd, invoiceNumber, itemCount, itemCountOperator, onlyUrgent, ordem, ordenarPor, pagina, preNote, purchaseOrder, recipientCnpj, sapCode, somenteServico, supplierCnpj, supplierName, tomorrowFilterDate]);
  // Trocar de aba ou de filtro recomeça a contagem: a página 3 de uma busca não
  // é a página 3 da seguinte.
  useEffect(() => { setPagina(1); }, [activeStatus, dailyFilterDate, date, dateEnd, invoiceNumber, itemCount, itemCountOperator, onlyUrgent, preNote, purchaseOrder, recipientCnpj, sapCode, supplierCnpj, supplierName, tomorrowFilterDate]);
  const agenda = trpc.appointments.list.useQuery(listInput);
  // Quantas mensagens cada nota tem, e quantas são novas. O sino do topo diz
  // que existe mensagem; sem isto, o operador teria que abrir conversa por
  // conversa para descobrir em qual.
  const mensagens = trpc.messages.porNota.useQuery(undefined, { refetchInterval: 60_000 });
  // A data que alguém propôs e ainda espera resposta. Sem isto, a nota com
  // proposta em aberto e a que ninguém tocou diziam a mesma coisa na coluna.
  const sugestoes = trpc.suggestions.pendentesPorNota.useQuery(undefined, { refetchInterval: 60_000 });
  const sugestaoPorNota = useMemo(() => new Map((sugestoes.data ?? []).map(linha => [linha.appointmentId, { quando: linha.suggestedFor, doPlanejamento: linha.doPlanejamento }])), [sugestoes.data]);
  const mensagensPorNota = useMemo(() => new Map((mensagens.data ?? []).map(linha => [linha.appointmentId, linha])), [mensagens.data]);
  // O mesmo para a conversa da tratativa: o ícone era igual na nota com dez
  // recados e na sem nenhum, e quem cuida do backlog abria uma por uma.
  const tratativas = trpc.internalNotes.porNota.useQuery(undefined, { refetchInterval: 60_000 });
  const tratativasPorNota = useMemo(() => new Map((tratativas.data ?? []).map(linha => [linha.appointmentId, linha])), [tratativas.data]);
  // Quantas notas o filtro alcança. A lista devolve uma página; o número de
  // páginas só o banco sabe.
  const totalDoFiltro = trpc.appointments.total.useQuery(listInput, { placeholderData: anterior => anterior });
  // As contagens das abas vêm contadas do banco. Antes a tela baixava a tabela
  // inteira só para exibir sete números.
  // As bolinhas das abas contam o mesmo recorte que a tabela: o status e a
  // paginação saem do que vai para a contagem, o resto do filtro fica.
  const filtroDasContagens = useMemo(() => {
    const { status: _status, limit: _limit, offset: _offset, excludeBacklog: _backlog, ...resto } = listInput;
    return resto;
  }, [listInput]);
  const contagens = trpc.appointments.counts.useQuery(filtroDasContagens, { placeholderData: anterior => anterior });
  const devolverAoBacklog = trpc.appointments.voltarParaBacklog.useMutation({
    onSuccess: () => {
      toast.success("Nota devolvida ao backlog. O planejamento já a vê na fila.");
      setVoltarParaBacklog(null);
      utils.appointments.list.invalidate();
      utils.appointments.counts.invalidate();
    },
    onError: erro => toast.error(erro.message),
  });
  const reverter = trpc.appointments.voltarParaPendente.useMutation({
    onSuccess: () => {
      toast.success("Nota devolvida para pendente. O MIRO e o recebimento foram desfeitos.");
      setVoltarParaPendente(null);
      utils.appointments.list.invalidate();
      utils.appointments.counts.invalidate();
    },
    onError: erro => toast.error(erro.message),
  });
  const activeSupplier = trpc.appointments.activeForSupplier.useQuery({ supplierId: selected?.supplierId ?? 1 }, { enabled: Boolean(selected) });
  const pendingSuggestions = trpc.suggestions.list.useQuery({ appointmentId: selected?.id ?? 1, status: "pending" }, { enabled: Boolean(selected) });
  const updateStatus = trpc.appointments.updateStatus.useMutation({ onSuccess: () => { toast.success("Status atualizado."); setFinalizeTarget(null); utils.appointments.list.invalidate(); utils.calendar.list.invalidate(); }, onError: error => toast.error(error.message) });
  const rescue = trpc.appointments.rescue.useMutation({ onSuccess: () => { toast.success("Item resgatado para novo tratamento."); utils.appointments.list.invalidate(); }, onError: error => toast.error(error.message) });
  const schedule = trpc.appointments.schedule.useMutation({ onSuccess: () => { toast.success("Agendamento confirmado."); setSelected(null); setAcceptedSuggestionId(undefined); utils.appointments.list.invalidate(); utils.calendar.list.invalidate(); utils.suggestions.list.invalidate(); }, onError: error => toast.error(error.message) });
  const marcarUrgencia = trpc.appointments.marcarUrgencia.useMutation({
    onSuccess: () => { utils.appointments.list.invalidate(); },
    onError: erro => toast.error(`A sugestão foi enviada, mas a urgência não foi marcada: ${erro.message}`),
  });
  const createSuggestion = trpc.suggestions.create.useMutation({ onSuccess: () => { toast.success(suggestUrgente ? "Sugestão enviada ao Operador, marcada como urgente." : "Sugestão enviada ao Operador."); setSuggestTarget(null); setSuggestNotes(""); setSuggestUrgente(false); setSuggestMotivoUrgencia(""); utils.suggestions.list.invalidate(); utils.suggestions.pendentesPorNota.invalidate(); }, onError: error => toast.error(error.message) });
  const confirmPreNote = trpc.appointments.confirmPreNote.useMutation({ onSuccess: () => { toast.success("Pré-nota confirmada com sucesso."); setPreNoteTarget(null); utils.appointments.list.invalidate(); }, onError: error => toast.error(error.message) });
  const desfazerPreNotaMut = trpc.appointments.desfazerPreNota.useMutation({ onSuccess: () => { toast.success("Confirmação de pré-nota desfeita."); setDesfazerPreNota(null); utils.appointments.list.invalidate(); }, onError: error => toast.error(error.message) });

  useEffect(() => { if (auth.data && !isPortalSchedulingDesk(auth.data.role as PortalRole)) setLocation(homePathFor(auth.data.role as PortalRole)); if (auth.data === null) setLocation("/"); }, [auth.data, setLocation]);
  // Abrir a conversa por link (?chat=123) busca aquela nota, e não a tabela
  // inteira para procurar dentro dela.
  const notaDoLink = Number(new URLSearchParams(window.location.search).get("chat")) || 0;
  // A conversa da tratativa também abre por link (?tratativa=123): é para onde
  // o aviso do sino aponta, e o operador não tem a tela do backlog no menu.
  const tratativaDoLink = Number(new URLSearchParams(window.location.search).get("tratativa")) || 0;
  const notaDaTratativa = trpc.appointments.byId.useQuery({ appointmentId: tratativaDoLink }, { enabled: tratativaDoLink > 0 });
  const notaPedidaPeloLink = trpc.appointments.byId.useQuery({ appointmentId: notaDoLink }, { enabled: notaDoLink > 0 });
  useEffect(() => {
    const nota = notaPedidaPeloLink.data;
    if (!nota) return;
    setChatTarget({ id: nota.id, invoiceNumber: nota.invoiceNumber, serviceType: nota.serviceType, invoiceSupplierName: nota.invoiceSupplierName });
  }, [notaPedidaPeloLink.data, location]);
  useEffect(() => {
    const nota = notaDaTratativa.data;
    if (nota) setTratativa({ id: nota.id, invoiceNumber: nota.invoiceNumber, status: nota.status });
  }, [notaDaTratativa.data, location]);
  // O backlog é o que travou e precisa voltar para a fila. Continua fora das
  // outras abas para não inflar a contagem do dia, mas agora tem a sua.
  // O que a tabela mostra é a página que o banco devolveu, sem peneira aqui: o
  // backlog e o dia já saem filtrados de lá. Peneirar depois de paginar daria
  // páginas de 22 linhas onde deveriam vir 25.
  const visibleAgenda = agenda.data ?? [];
  const counters = useMemo(() => {
    const porStatus: Record<string, number> = contagens.data ?? {};
    const de = (status: string) => porStatus[status] ?? 0;
    // "Todos" é tudo menos o backlog, que tem aba e fila próprias.
    const total = Object.entries(porStatus).reduce((soma, [status, quantidade]) => (status === "backlog" ? soma : soma + quantidade), 0);
    return { all: total, pending: de("pending"), scheduled: de("scheduled"), received: de("received"), completed: de("completed"), backlog: de("backlog"), rejected: de("rejected") };
  }, [contagens.data]);
  const totalFiltrado = totalDoFiltro.data ?? visibleAgenda.length;
  const totalDePaginas = Math.max(1, Math.ceil(totalFiltrado / POR_PAGINA));
  /** Agendadas cujo horário já passou sem recebimento. */
  const atrasadas = contagens.data?.atrasadas ?? 0;
  const isTodayFilterApplied = Boolean(dailyFilterDate);
  const isTomorrowFilterApplied = Boolean(tomorrowFilterDate);
  const dayShortcut: "todos" | "hoje" | "amanha" = isTodayFilterApplied
    ? "hoje"
    : isTomorrowFilterApplied
      ? "amanha"
      : "todos";

  const aplicarSugestao = useCallback((suggestion: { id: number; suggestedFor: Date }) => { const dateTime = new Date(suggestion.suggestedFor); setScheduleDate(datePart(dateTime)); setScheduleTime(dateTime.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false })); setAcceptedSuggestionId(suggestion.id); }, []);

  /**
   * A data do planejamento já entra preenchida ao abrir a janela.
   *
   * Quando o planejamento propôs uma data, é ela que vale: deixar o Operador
   * procurá-la na lista e clicar em "Usar esta" é pedir um passo a mais para
   * chegar no mesmo lugar — e é o passo que se esquece num dia cheio. A do
   * fornecedor continua esperando escolha: ali a decisão é mesmo do balcão.
   */
  useEffect(() => {
    if (!selected || acceptedSuggestionId) return;
    const escolhida = sugestaoPrioritaria(pendingSuggestions.data ?? []);
    if (escolhida && ehDoPlanejamento(escolhida)) aplicarSugestao(escolhida);
  }, [selected, pendingSuggestions.data, acceptedSuggestionId, aplicarSugestao]);

  /** Um atalho de data por vez, e escolher "Todos" limpa a data digitada. */
  function applyDayShortcut(next: "todos" | "hoje" | "amanha") {
    setDailyFilterDate(next === "hoje" ? todayValue() : null);
    setTomorrowFilterDate(next === "amanha" ? tomorrowValue() : null);
    setDate("");
    setActiveStatus("all");
  }
  if (auth.isLoading) return <LoadingTruck label="Preparando a central do operador" />;
  if (!auth.data || !isPortalSchedulingDesk(auth.data.role as PortalRole)) return <div className="min-h-screen bg-canvas" />;

  // O planejador chega até aqui, mas a data quem crava é o Operador: para ele o
  // botão de agendar vira um pedido, que entra na mesma fila das sugestões do
  // fornecedor e espera o aceite.
  const podeConfirmar = isPortalOperator(auth.data.role as PortalRole);
  const podeResgatar = isPortalResgatador(auth.data.role as PortalRole);
  // Desfazer um status já dado é correção, não operação: fica com o administrador.
  const ehAdmin = isPortalAdmin(auth.data.role as PortalRole);
  // Propor data sem marcá-la. Para o planejador é a única forma; para quem
  // também confirma, é a ação a mais.
  const podeSugerir = podeSugerirData(auth.data.role as PortalRole);
  const podeAgir = !ehSomenteConsulta(auth.data.role as PortalRole);

  const clearFilters = () => { setDate(""); setDateEnd(""); setDailyFilterDate(null); setTomorrowFilterDate(null); setInvoiceNumber(""); setSupplierName(""); setRecipientCnpj(""); setPurchaseOrder(""); setSapCode(""); setSupplierCnpj(""); setItemCountOperator(">="); setItemCount(""); setOnlyUrgent(false); setPreNote("all"); setActiveStatus("all"); };
  const openSuggest = (item: Appointment) => { setSuggestTarget(item); setSuggestDate(""); setSuggestTime(""); setSuggestNotes(""); };
  const openSchedule = (item: Appointment) => {
    if (!podeConfirmar) return openSuggest(item);
    setSelected(item); setScheduleDate(""); setScheduleTime(""); setAcceptedSuggestionId(undefined);
  };
  const openFinalize = (item: Appointment) => { setFinalizeTarget(item); setFinalizeMode("sucesso"); setMiro(""); setFinalizeNote(""); setFinalizeReason(""); };
  const confirmFinalize = () => {
    if (!finalizeTarget) return;
    if (finalizeMode === "problema") {
      // As mesmas exigências do servidor, aqui só para responder na hora.
      if (!finalizeReason) return toast.error("Selecione o motivo do backlog.");
      if (!finalizeNote.trim()) return toast.error("Descreva o que houve.");
      updateStatus.mutate({ appointmentId: finalizeTarget.id, status: "backlog", backlogReasonCode: finalizeReason, note: finalizeNote.trim() });
      return;
    }
    // A nota da RVD e a da LLT não têm SAP, e portanto não têm MIRO: fecham
    // sem ele. A da Amil continua cobrando.
    if (!recursosDaNota(finalizeTarget.recipientCnpj).temMiro) {
      updateStatus.mutate({ appointmentId: finalizeTarget.id, status: "completed" });
      return;
    }
    // A mesma regra do servidor, aqui só para responder na hora em vez de
    // depois da ida e volta.
    if (!normalizeMiroNumber(miro)) return toast.error(`O número MIRO deve ter exatamente ${MIRO_DIGITS} dígitos.`);
    updateStatus.mutate({ appointmentId: finalizeTarget.id, status: "completed", miroNumber: miro });
  };
  const confirmSuggestion = () => {
    if (!suggestTarget || !suggestDate || !suggestTime) return toast.error("Informe a data e a hora que você sugere.");
    // A urgência vai junto da proposta, e não depois: é a mesma decisão. Se o
    // pedido de urgência falhar, a sugestão já está enviada — o aviso diz o que
    // ficou de fora em vez de deixar as duas coisas em dúvida.
    if (suggestUrgente) {
      marcarUrgencia.mutate({ appointmentId: suggestTarget.id, urgente: true, motivo: suggestMotivoUrgencia.trim() || undefined });
    }
    createSuggestion.mutate({ appointmentId: suggestTarget.id, suggestedFor: new Date(`${suggestDate}T${suggestTime}:00`).toISOString(), notes: suggestNotes.trim() || undefined });
  };
  const confirmSchedule = () => { if (!selected || !scheduleDate || !scheduleTime) return toast.error("Informe a data e a hora do recebimento."); schedule.mutate({ appointmentId: selected.id, scheduledFor: new Date(`${scheduleDate}T${scheduleTime}:00`).toISOString(), acceptedSuggestionId }); };

  return <PortalLayout user={auth.data} title="Agendamentos" subtitle="Gestão e monitoramento de agendamentos e recebimentos." onLogout={() => logout.mutate()} actions={podeConfirmar ? <div className="flex flex-wrap items-center gap-2">{recursosDaEmpresa.temNotaDeServico && <Button onClick={() => setNotaDeServicoAberta(true)} variant="outline" className="shrink-0 whitespace-nowrap rounded-xl border-line bg-surface font-bold text-rvd-plum hover:bg-rvd-plum-pale"><Wrench className="size-4" />Nota de serviço</Button>}<Button onClick={() => setReceiptOpen(true)} className="shrink-0 whitespace-nowrap rounded-xl bg-brand font-bold text-white hover:bg-brand/90"><ClipboardCheck className="size-4" />Recebimento sem agendamento</Button></div> : undefined}>
    <section className="rounded-3xl bg-sunken p-4 sm:p-6">
      {/* O que filtra mora junto: o dia, o botão de filtros e as abas ficam no
          mesmo quadro. No cabeçalho eles disputavam a linha com as ações e, em
          tela de 1280, o "Filtros" caía para fora da janela. */}
      <div className="flex flex-wrap items-center justify-between gap-3"><SegmentedControl value={dayShortcut} onChange={applyDayShortcut} options={[{ value: "todos", label: "Todos" }, { value: "hoje", label: "Hoje" }, { value: "amanha", label: "Amanhã" }]} className="shrink-0" /><Button onClick={() => setFiltersOpen(value => !value)} variant="outline" aria-pressed={filtersOpen} className="shrink-0 whitespace-nowrap rounded-xl border-line bg-surface font-bold text-ink-soft hover:bg-canvas hover:text-ink"><Filter className="size-4" />Filtros<ChevronDown className={`size-4 transition ${filtersOpen ? "rotate-180" : ""}`} /></Button></div>
      {filtersOpen && <div className="mt-5 panel p-5"><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <FilterField label="Número do pedido" value={purchaseOrder} onChange={setPurchaseOrder} placeholder="Nº do pedido..." />
        <FilterField label="Código SAP" value={sapCode} onChange={setSapCode} placeholder="Cód. SAP do material..." />
        <FilterField label="Nome do fornecedor" value={supplierName} onChange={setSupplierName} placeholder="Parte do nome..." />
        <FilterField label="CNPJ do fornecedor" value={supplierCnpj} onChange={setSupplierCnpj} placeholder="00.000.000/0000-00" />
        <FilterField label="Número da nota" value={invoiceNumber} onChange={setInvoiceNumber} placeholder="Uma NF ou a lista colada" title="Dá para colar várias de uma vez, separadas por vírgula, espaço ou quebra de linha. As que não aparecerem na lista não estão no sistema." />
        <SeletorDeDestinatario value={recipientCnpj} onChange={setRecipientCnpj} />
        <div>
          <Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Qtd. de itens na nota</Label>
          <div className="mt-2 flex gap-2">
            <select value={itemCountOperator} onChange={evento => setItemCountOperator(evento.target.value as ">=" | "<=" | "=")} className="h-10 shrink-0 rounded-xl border border-line bg-surface px-2 text-sm font-bold text-rvd-plum focus:outline-none focus:ring-2 focus:ring-rvd-blue"><option value=">=">≥</option><option value="<=">≤</option><option value="=">=</option></select>
            <Input type="number" min={0} value={itemCount} onChange={evento => setItemCount(evento.target.value)} placeholder="0" className="border-line text-rvd-plum" />
          </div>
        </div>
        <div><Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Data inicial</Label><Input type="date" value={date} onChange={event => { setDate(event.target.value); setDailyFilterDate(null); setTomorrowFilterDate(null); }} className="mt-2 border-line text-rvd-plum" /></div>
        <div><Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Data final</Label><Input type="date" value={dateEnd} onChange={event => { setDateEnd(event.target.value); setDailyFilterDate(null); setTomorrowFilterDate(null); }} className="mt-2 border-line text-rvd-plum" /></div>
        <div className="flex items-end">
          <button type="button" role="switch" aria-checked={onlyUrgent} onClick={() => setOnlyUrgent(valor => !valor)} className="inline-flex h-10 items-center gap-3 text-xs font-bold uppercase tracking-wide text-rvd-plum">
            <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${onlyUrgent ? "bg-state-stop" : "bg-line"}`}><span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${onlyUrgent ? "left-[1.375rem]" : "left-0.5"}`} /></span>
            Apenas urgentes
          </button>
        </div>
        <div className="xl:col-span-2">
          <Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Pré-nota</Label>
          <SegmentedControl value={preNote} onChange={setPreNote} options={[{ value: "all" as const, label: "Todas" }, { value: "done" as const, label: "Realizada" }, { value: "pending" as const, label: "Pendente" }]} className="mt-2 w-fit" />
        </div>
      </div><Button onClick={clearFilters} variant="ghost" className="mt-5 px-0 text-rvd-plum hover:bg-transparent hover:text-rvd-plum"><X className="size-4" />Limpar filtros</Button></div>}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2 border-t border-line pt-5">{tabs.filter(tab => tab.id !== "backlog" || recursosDaEmpresa.temBacklog).map(tab => { const Icon = tab.icon; const count = counters[tab.id]; const active = activeStatus === tab.id; const showsCounter = CONTADOR_NA_ABA.has(tab.id);
        // Nota agendada com hora já passada é caminhão que não chegou: a aba
        // pisca até alguém resolver, para o atraso não passar despercebido.
        const atrasada = tab.id === "scheduled" && atrasadas > 0; return <button key={tab.id} onClick={() => setActiveStatus(tab.id)} title={atrasada ? `${atrasadas} nota(s) agendada(s) com o horário já vencido` : undefined} className={`relative inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-[11px] font-bold uppercase tracking-wide transition ${active ? "border-rvd-plum bg-brand text-white" : "border-line bg-surface text-rvd-plum hover:bg-rvd-plum-pale"} ${atrasada ? "rvd-piscando border-state-stop ring-2 ring-state-stop/40" : ""}`}><Icon className="size-3.5" />{tab.label}{showsCounter && count > 0 && <span className={`-right-2 -top-2 absolute flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-extrabold tabular-nums ${active ? "bg-rvd-blue text-rvd-plum" : "bg-brand text-white"}`}>{count}</span>}</button>; })}
        <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:block" />
        {recursosDaEmpresa.temNotaDeServico && <button onClick={() => setSomenteServico(valor => !valor)} className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-[11px] font-bold uppercase tracking-wide transition ${somenteServico ? "border-rvd-plum bg-brand text-white" : "border-line bg-surface text-rvd-plum hover:bg-rvd-plum-pale"}`}><Wrench className="size-3.5" />Serviço</button>}</div>
      {somenteServico && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-rvd-plum-pale px-4 py-3 text-xs font-bold text-rvd-plum"><span className="inline-flex items-center gap-2"><Wrench className="size-4" />Você está vendo as notas de serviço — não as notas de produto.</span><button onClick={() => setSomenteServico(false)} className="underline">Voltar aos produtos</button></div>}
    </section>
      <section className="mt-6 overflow-hidden panel"><div className="overflow-x-auto"><table className="w-full min-w-[1060px] text-left"><thead className="bg-sunken"><tr className="text-[10px] font-bold uppercase tracking-[0.1em] text-ink-faint"><Cabecalho coluna="status" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>Status</Cabecalho><Cabecalho coluna="fornecedor" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>Fornecedor</Cabecalho><Cabecalho coluna="destinatario" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>Destinatário</Cabecalho><Cabecalho coluna="nota" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>Nota fiscal</Cabecalho><Cabecalho coluna="pedido" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>Pedido</Cabecalho><Cabecalho coluna="agendamento" atual={ordenarPor} ordem={ordem} onOrdenar={ordenarPela}>{activeStatus === "rejected" ? "Motivo da recusa" : activeStatus === "pending" ? "Confirmação" : activeStatus === "received" ? "Recebimento" : "Agendamento"}</Cabecalho><th className="px-3 py-3 text-right">Ações</th></tr></thead><tbody>{agenda.isLoading ? <tr><td colSpan={7} className="py-20 text-center text-sm font-bold text-rvd-plum">Carregando agendamentos...</td></tr> : visibleAgenda.length ? visibleAgenda.map(item => <AppointmentRow key={item.id} item={item} activeStatus={activeStatus} canConfirm={podeConfirmar} podeResgatar={podeResgatar} onFinalize={() => openFinalize(item)} onDetails={() => setDetails(item)} onHistory={() => setDateHistory(item)} onChat={() => setChatTarget(item)} onTratativa={() => setTratativa({ id: item.id, invoiceNumber: item.invoiceNumber, status: item.status })} onPreNote={() => item.preNoteConfirmedAt ? setDesfazerPreNota(item) : setPreNoteTarget(item)} onSchedule={() => openSchedule(item)} onSugerir={() => openSuggest(item)} podeSugerir={podeSugerir} podeAgir={podeAgir} onRejeitar={() => setRejeitarPendente(item)} mensagens={mensagensPorNota.get(item.id)} tratativas={tratativasPorNota.get(item.id)} sugerida={sugestaoPorNota.get(item.id) ?? null} onUpdate={(status, reason) => status === "received" ? setConfirmarRecebimento(item) : updateStatus.mutate({ appointmentId: item.id, status, rejectionReason: reason })} onRescue={() => rescue.mutate({ appointmentId: item.id })} ehAdmin={ehAdmin} onVoltarParaPendente={() => setVoltarParaPendente(item)} onVoltarParaBacklog={() => setVoltarParaBacklog(item)} onCorrigirMotivo={() => setCorrigirMotivo(item)} />) : <tr><td colSpan={7} className="px-4 py-16 text-center"><Search className="mx-auto size-7 text-rvd-plum" /><p className="mt-3 font-bold text-rvd-plum">Nenhum agendamento encontrado</p><p className="mt-1 text-sm text-ink-soft">Ajuste os filtros ou selecione outra aba de status.</p></td></tr>}</tbody></table></div>{visibleAgenda.length > 0 && <BarraDePaginas pagina={pagina} totalDePaginas={totalDePaginas} total={totalFiltrado} primeira={(pagina - 1) * POR_PAGINA + 1} ultima={Math.min(pagina * POR_PAGINA, totalFiltrado)} onPagina={setPagina} />}</section>
    <FinalizeDialog item={finalizeTarget} open={Boolean(finalizeTarget)} onOpenChange={open => !open && setFinalizeTarget(null)} mode={finalizeMode} onMode={setFinalizeMode} miro={miro} onMiro={setMiro} note={finalizeNote} onNote={setFinalizeNote} reason={finalizeReason} onReason={setFinalizeReason} onConfirm={confirmFinalize} loading={updateStatus.isPending} />
    <SuggestDialog item={suggestTarget} open={Boolean(suggestTarget)} onOpenChange={open => !open && setSuggestTarget(null)} date={suggestDate} time={suggestTime} notes={suggestNotes} onDate={setSuggestDate} onTime={setSuggestTime} onNotes={setSuggestNotes} urgente={suggestUrgente} onUrgente={setSuggestUrgente} motivoUrgencia={suggestMotivoUrgencia} onMotivoUrgencia={setSuggestMotivoUrgencia} onConfirm={confirmSuggestion} loading={createSuggestion.isPending} />
    <ScheduleDialog item={selected} open={Boolean(selected)} onOpenChange={open => !open && setSelected(null)} date={scheduleDate} time={scheduleTime} onDate={setScheduleDate} onTime={setScheduleTime} onConfirm={confirmSchedule} loading={schedule.isPending} activeAppointments={activeSupplier.data?.filter(item => item.id !== selected?.id) ?? []} suggestions={pendingSuggestions.data ?? []} acceptedSuggestionId={acceptedSuggestionId} onAcceptSuggestion={aplicarSugestao} />
    <AppointmentDetailsDialog appointment={details} open={Boolean(details)} onOpenChange={open => !open && setDetails(null)} onHistory={() => { if (details) { setDateHistory(details); setDetails(null); } }} />
    <AppointmentDateHistoryDialog appointment={dateHistory} open={Boolean(dateHistory)} onOpenChange={open => !open && setDateHistory(null)} />
    <ConfirmacaoDialog
      aberto={Boolean(confirmarRecebimento)}
      onFechar={() => setConfirmarRecebimento(null)}
      icone={ClipboardCheck}
      titulo="Confirmar o recebimento?"
      descricao={confirmarRecebimento ? `NF ${confirmarRecebimento.invoiceNumber || "não identificada"} · ${confirmarRecebimento.invoiceSupplierName || confirmarRecebimento.supplierName || "Fornecedor"}` : ""}
      corpo="Ao confirmar, a nota sai da agenda e entra na fila de lançamento. Só o administrador consegue desfazer isso depois."
      rotulo="Sim, recebi a nota"
      carregando={updateStatus.isPending}
      onConfirmar={() => { if (confirmarRecebimento) { updateStatus.mutate({ appointmentId: confirmarRecebimento.id, status: "received" }); setConfirmarRecebimento(null); } }}
    />
    <RecusaDialog
      item={rejeitarPendente}
      aberto={Boolean(rejeitarPendente)}
      onFechar={() => setRejeitarPendente(null)}
      carregando={updateStatus.isPending}
      onConfirmar={(motivo, codigo) => {
        if (!rejeitarPendente) return;
        updateStatus.mutate({ appointmentId: rejeitarPendente.id, status: "rejected", rejectionReason: motivo, rejectionReasonCode: codigo });
        setRejeitarPendente(null);
      }}
    />

    <ConfirmacaoDialog
      aberto={Boolean(desfazerPreNota)}
      onFechar={() => setDesfazerPreNota(null)}
      icone={Undo2}
      titulo="Desfazer a confirmação de pré-nota?"
      descricao={desfazerPreNota ? `NF ${desfazerPreNota.invoiceNumber || "não identificada"} · ${desfazerPreNota.invoiceSupplierName || desfazerPreNota.supplierName || "Fornecedor"}` : ""}
      corpo="A marca sai da nota e ela volta a aparecer como pré-nota pendente. O histórico guarda quem marcou e quem desmarcou."
      rotulo="Desfazer"
      carregando={desfazerPreNotaMut.isPending}
      onConfirmar={() => desfazerPreNota && desfazerPreNotaMut.mutate({ appointmentId: desfazerPreNota.id })}
    />

    <ConfirmacaoDialog
      aberto={Boolean(voltarParaPendente)}
      onFechar={() => setVoltarParaPendente(null)}
      icone={Undo2}
      perigo
      titulo="Voltar a nota para pendente?"
      descricao={voltarParaPendente ? `NF ${voltarParaPendente.invoiceNumber || "não identificada"} · ${statusCopy[voltarParaPendente.status as PortalStatus]}` : ""}
      corpo="A nota volta para o começo da fila. O recebimento, o número MIRO e a confirmação de pré-nota são desfeitos, e o que ela tinha fica registrado no histórico."
      rotulo="Voltar para pendente"
      carregando={reverter.isPending}
      onConfirmar={() => voltarParaPendente && reverter.mutate({ appointmentId: voltarParaPendente.id })}
    />
    <CorrigirMotivoDoBacklogDialog
      nota={corrigirMotivo}
      aberto={Boolean(corrigirMotivo)}
      onFechar={() => setCorrigirMotivo(null)}
      onCorrigido={() => { utils.appointments.list.invalidate(); utils.appointments.counts.invalidate(); }}
    />
    <VoltarParaBacklogDialog
      item={voltarParaBacklog}
      aberto={Boolean(voltarParaBacklog)}
      onFechar={() => setVoltarParaBacklog(null)}
      carregando={devolverAoBacklog.isPending}
      onConfirmar={(codigo, descricao) => voltarParaBacklog && devolverAoBacklog.mutate({ appointmentId: voltarParaBacklog.id, backlogReasonCode: codigo, backlogReason: descricao || undefined })}
    />
    <ConversaDoBacklogDialog somenteLeitura={!podeAgir || tratativa?.status !== "backlog"} appointmentId={tratativa?.id ?? null} invoiceNumber={tratativa?.invoiceNumber ?? null} open={Boolean(tratativa)} onOpenChange={aberto => { if (!aberto) { setTratativa(null); if (window.location.search.includes("tratativa=")) setLocation("/operador"); } }} /><NotaDeServicoDialog open={notaDeServicoAberta} onOpenChange={setNotaDeServicoAberta} onCriada={() => { utils.appointments.list.invalidate(); utils.appointments.counts.invalidate(); }} /><AppointmentChatDialog appointment={chatTarget} currentUserId={auth.data.id} podeApagarDeTodos={ehAdmin} somenteLeitura={!podeAgir} open={Boolean(chatTarget)} onOpenChange={open => { if (!open) { setChatTarget(null); if (window.location.search.includes("chat=")) setLocation("/operador"); } }} />
    <PreNoteConfirmDialog item={preNoteTarget} open={Boolean(preNoteTarget)} onOpenChange={open => !open && setPreNoteTarget(null)} onConfirm={() => preNoteTarget && confirmPreNote.mutate({ appointmentId: preNoteTarget.id })} loading={confirmPreNote.isPending} />
    <UnscheduledReceiptDialog open={receiptOpen} onOpenChange={setReceiptOpen} onRegistered={() => { utils.appointments.list.invalidate(); utils.calendar.list.invalidate(); }} />
  </PortalLayout>;
}

function FilterField({ label, value, onChange, placeholder, title }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; title?: string }) { return <div><Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">{label}</Label><div className="relative mt-2"><Search className="absolute left-3 top-3 size-4 text-rvd-plum" /><Input value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} title={title} className="border-line pl-9 text-rvd-plum placeholder:text-ink-soft" /></div></div>; }

function AppointmentRow({ item, activeStatus, canConfirm, podeResgatar, onDetails, onHistory, onChat, onTratativa, onPreNote, onSchedule, onSugerir, podeSugerir, podeAgir, onUpdate, onRescue, onFinalize, onRejeitar, ehAdmin, onVoltarParaPendente, onVoltarParaBacklog, onCorrigirMotivo, mensagens, tratativas, sugerida }: { item: Appointment; activeStatus: StatusTab; canConfirm: boolean; podeResgatar: boolean; onFinalize: () => void; onDetails: () => void; onHistory: () => void; onChat: () => void; onTratativa: () => void; onPreNote: () => void; onSchedule: () => void; onSugerir: () => void; podeSugerir: boolean; podeAgir: boolean; onUpdate: (status: Exclude<PortalStatus, "pending">, reason?: string) => void; onRescue: () => void; onRejeitar: () => void; mensagens?: ContagemDeMensagens; tratativas?: ContagemDeMensagens; sugerida?: { quando: Date | string; doPlanejamento: boolean } | null; ehAdmin: boolean; onVoltarParaPendente: () => void; onVoltarParaBacklog: () => void; onCorrigirMotivo: () => void }) { const displaySupplier = item.invoiceSupplierName || item.supplierName || "Fornecedor"; const showReceivedMoment = item.status === "received" && Boolean(item.receivedAt); const hasConfirmedSchedule = hasConfirmedAppointmentMoment(item.status as PortalStatus); const displayedMoment = getAppointmentMomentForDisplay({ status: item.status as PortalStatus, scheduledFor: item.scheduledFor, receivedAt: item.receivedAt }); const destinatario = rotuloDoDestinatario(item.recipientCnpj); const pedidos = pedidosDaNota(item.purchaseOrder); // Agendada com a hora já vencida e ninguém recebeu: o caminhão não chegou.
  // A linha pisca junto com a aba, para o atraso ser visto por quem está
  // olhando a lista e não o contador.
  const atrasada = item.status === "scheduled" && new Date(item.scheduledFor).getTime() < Date.now(); return <tr title={atrasada ? "Horário combinado já passou e a nota não foi recebida" : undefined} className={`border-t border-line align-middle text-sm ${atrasada ? "rvd-piscando-fundo" : ""}`}><td className="px-3 py-3"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusStyle[item.status as PortalStatus]}`}>{statusCopy[item.status as PortalStatus]}</span><UrgenciaBadge purchaseOrder={item.purchaseOrder} marcadaEm={item.urgenteMarcadoEm} motivo={item.urgenteMotivo} className="mt-1.5 flex w-fit" />{/* A nota que travou e depois fechou continua concluída, mas não é a mesma coisa que a que entrou direto: a etiqueta é o que diferencia as duas na lista. */}{(item.status === "completed" || item.status === "received") && passouPeloBacklog(item) && <span title={`Passou pelo backlog — ${rotuloDoMotivo(item.backlogReasonCode)}${item.backlogReason ? `: ${item.backlogReason}` : ""}`} className="mt-1.5 flex w-fit items-center gap-1 rounded bg-state-stop-bg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-state-stop"><AlertTriangle className="size-3" />Backlog</span>}</td><td className="px-3 py-3"><p title={displaySupplier} className="line-clamp-2 max-w-40 text-[13px] font-bold leading-4 text-rvd-plum">{displaySupplier}</p><p title={item.supplierEmail ?? undefined} className="mt-0.5 max-w-40 truncate text-[11px] text-ink-soft">{item.supplierEmail}</p>{/* A nota de serviço não tem carga nem XML, e quem confere a linha precisa saber disso antes de abrir: a etiqueta diz de que natureza é a nota ali mesmo, junto de quem a emitiu. */}{item.source === "servico" && <span className="mt-1.5 inline-flex rounded bg-rvd-plum-pale px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rvd-plum">Serviço</span>}</td><td className="px-3 py-3"><div title={destinatario.tooltip} className={destinatario.unidade ? "font-display text-[13px] font-extrabold leading-4 text-ink" : ""}><p className={destinatario.unidade ? "" : "font-bold text-rvd-plum"}>{destinatario.principal}</p><p className={destinatario.unidade ? "" : "mt-1 text-xs text-ink-soft"}>{destinatario.secundaria}</p></div></td><td className="px-3 py-3"><button type="button" onClick={onDetails} title="Ver detalhes da nota" className="font-display text-base font-extrabold leading-5 text-ink transition hover:text-rvd-plum hover:underline">{item.invoiceNumber || "—"}</button><p className="text-[10px] text-ink-soft">{sourceCopy[item.source]}</p></td><td className="px-3 py-3">{pedidos.length ? <div className="flex flex-col items-start gap-1">{pedidos.map(pedido => <span key={pedido} className={`rounded px-2 py-0.5 text-[11px] font-bold ${pedidoEhUrgente(pedido) ? "bg-state-stop-bg text-state-stop" : "bg-rvd-plum-pale text-rvd-plum"}`}>{pedido}</span>)}</div> : <span className="text-xs text-ink-soft">—</span>}</td><td className="px-3 py-3">{activeStatus === "rejected" ? <p className="max-w-36 text-[12px] font-semibold leading-4 text-red-700">{item.rejectionReason || "Motivo não informado"}</p> : hasConfirmedSchedule ? <><p className="text-[13px] font-bold text-rvd-plum">{new Date(displayedMoment).toLocaleDateString("pt-BR")}</p><p className="text-[11px] text-ink-soft">{new Date(displayedMoment).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>{showReceivedMoment && <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-rvd-plum">Recebido em</p>}</> : sugerida ? <><p className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${sugerida.doPlanejamento ? "bg-rvd-plum text-white" : "bg-rvd-blue-pale text-rvd-plum"}`} title={sugerida.doPlanejamento ? "Data proposta pelo planejamento — tem prioridade sobre a do fornecedor" : "Data proposta pelo fornecedor"}><CalendarClock className="size-3" />{sugerida.doPlanejamento ? "Planejamento" : "Sugestão"}</p><p className="mt-1 text-[13px] font-bold text-rvd-plum">{new Date(sugerida.quando).toLocaleDateString("pt-BR")}</p><p className="text-[11px] text-ink-soft">{new Date(sugerida.quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p></>: <p className="max-w-32 text-[12px] font-semibold leading-4 text-rvd-plum">Aguardando confirmação</p>}</td><td className="px-3 py-3"><div className="flex items-center justify-end gap-1.5 text-rvd-plum">{/* Três grupos, separados por um traço: os documentos da nota, o acompanhamento e a ação principal. O que se usa menos — detalhes, histórico, sugerir data, ações do administrador — fica no menu de três pontos. */}{item.source === "servico" ? <AnexoDaNota url={item.xmlUrl} nome={item.xmlFileName} ehServico /> : item.xmlUrl ? <DocumentosDaNota appointmentId={item.id} numero={item.invoiceNumber} /> : null}<span aria-hidden className="h-7 w-px bg-line" /><ActionIcon label={rotuloDaConversa(mensagens)} icon={MessageSquare} onClick={onChat} contagem={mensagens?.total ?? 0} novas={mensagens?.naoLidas ?? 0} />{/* A tratativa é outra conversa, interna, e continua para o planejador depois que a nota é concluída. */}{(item.status === "backlog" || (tratativas?.total ?? 0) > 0) && <ActionIcon label={rotuloDaTratativa(tratativas)} icon={MessagesSquare} onClick={onTratativa} contagem={tratativas?.total ?? 0} novas={tratativas?.naoLidas ?? 0} />}<ActionIcon label={canConfirm ? (item.preNoteConfirmedAt ? "Pré-nota confirmada — clique para desfazer" : "Confirmar pré-nota") : (item.preNoteConfirmedAt ? "Pré-nota confirmada" : "Pré-nota pendente")} icon={ClipboardCheck} onClick={onPreNote} confirmed={Boolean(item.preNoteConfirmedAt)} somenteLeitura={!canConfirm} />{/* modal={false}: o menu abre janelas (detalhes, histórico), e o menu modal deixava a tela travada depois de fechar a janela. */}<DropdownMenu modal={false}><DropdownMenuTrigger asChild><button type="button" title="Mais ações" aria-label="Mais ações" className="rounded-lg border border-rvd-plum/40 bg-surface p-1.5 text-rvd-plum shadow-sm transition hover:border-rvd-plum hover:bg-rvd-plum-pale data-[state=open]:border-rvd-plum data-[state=open]:bg-rvd-plum-pale"><MoreHorizontal className="size-[18px]" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-72 rounded-xl border border-rvd-plum/40 bg-surface p-1.5 shadow-xl"><DropdownMenuLabel className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-rvd-plum">Nota</DropdownMenuLabel><DropdownMenuItem onSelect={onDetails} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><FileText className="size-4" /></span>Ver detalhes da nota</DropdownMenuItem><DropdownMenuItem onSelect={onHistory} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><CalendarClock className="size-4" /></span>Histórico de datas</DropdownMenuItem>{/* O planejamento sugere data; quem marca e também planeja fica com as duas ações. */}{((item.status === "scheduled" && !canConfirm && podeAgir) || (canConfirm && podeSugerir && podeReceberSugestao(item.status as PortalStatus))) && <><DropdownMenuSeparator className="my-1 bg-line" /><DropdownMenuLabel className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-rvd-plum">Agenda</DropdownMenuLabel></>}{item.status === "scheduled" && !canConfirm && podeAgir && <DropdownMenuItem onSelect={onSchedule} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><CalendarDays className="size-4" /></span>Sugerir outra data</DropdownMenuItem>}{canConfirm && podeSugerir && podeReceberSugestao(item.status as PortalStatus) && <DropdownMenuItem onSelect={onSugerir} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><CalendarDays className="size-4" /></span>Sugerir data, sem marcar</DropdownMenuItem>}{ehAdmin && (item.status === "received" || item.status === "completed" || item.status === "backlog") && <><DropdownMenuSeparator className="my-1 bg-line" /><DropdownMenuLabel className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-rvd-plum">Administração</DropdownMenuLabel></>}{ehAdmin && (item.status === "received" || item.status === "completed") && <DropdownMenuItem onSelect={onVoltarParaPendente} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><Undo2 className="size-4" /></span>Voltar esta nota para pendente</DropdownMenuItem>}{/* A nota que fechou e não estava resolvida volta para a mesa de quem trata divergência, e não para o começo da fila. */}{ehAdmin && item.status === "completed" && recursosDaNota(item.recipientCnpj).temBacklog && <DropdownMenuItem onSelect={onVoltarParaBacklog} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><AlertTriangle className="size-4" /></span>Devolver esta nota ao backlog</DropdownMenuItem>}{ehAdmin && item.status === "backlog" && <DropdownMenuItem onSelect={onCorrigirMotivo} className="gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-ink focus:bg-rvd-plum-pale focus:text-rvd-plum"><span className="grid size-7 shrink-0 place-items-center rounded-md bg-rvd-plum-pale text-rvd-plum"><ScrollText className="size-4" /></span>Corrigir o motivo do backlog</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu><span aria-hidden className="h-7 w-px bg-line" /><PrimaryAction status={item.status as PortalStatus} canConfirm={canConfirm} podeResgatar={podeResgatar} podeAgir={podeAgir} onSchedule={onSchedule} onUpdate={onUpdate} onRescue={onRescue} onFinalize={onFinalize} onRejeitar={onRejeitar} /></div></td></tr>; }
/**
 * O arquivo que veio com a nota, a um clique da linha.
 *
 * A nota de serviço chega com o PDF e a do portal com o XML, e os dois moram
 * na mesma coluna. Até aqui era preciso abrir o detalhamento para chegar neles
 * — e quem confere um recebimento quer o documento à mão, não mais uma janela.
 * Sem arquivo, o clipe não aparece: um ícone que não leva a lugar nenhum é
 * pior do que nenhum ícone.
 */
function AnexoDaNota({ url, nome, ehServico }: { url: string | null; nome: string | null; ehServico: boolean }) {
  if (!url) return null;
  const rotulo = `${ehServico ? "Abrir o PDF da nota" : "Baixar o XML enviado"}${nome ? ` (${nome})` : ""}`;
  return (
    <a href={url} target="_blank" rel="noreferrer" title={rotulo} aria-label={rotulo} className="rounded-lg p-1.5 text-rvd-plum transition hover:bg-rvd-plum-pale">
      <Paperclip className="size-4" />
    </a>
  );
}


/** As colunas que a lista sabe ordenar. O servidor recusa qualquer outra. */
type ColunaOrdenavel = "fornecedor" | "destinatario" | "nota" | "pedido" | "agendamento" | "status";

/**
 * Um cabeçalho que ordena a lista ao ser clicado.
 *
 * A ordenação acontece no banco, e não no navegador: a tela mostra 25 de
 * 4.300, e ordenar só a página daria "a maior nota" entre vinte e cinco. A
 * seta aparece na coluna escolhida e diz para que lado a lista está.
 */
function Cabecalho({ coluna, atual, ordem, onOrdenar, children, className = "" }: { coluna: ColunaOrdenavel; atual: ColunaOrdenavel | ""; ordem: "asc" | "desc"; onOrdenar: (coluna: ColunaOrdenavel) => void; children: ReactNode; className?: string }) {
  const escolhida = atual === coluna;
  return (
    <th className={`px-3 py-3 ${className}`}>
      <button
        type="button"
        onClick={() => onOrdenar(coluna)}
        title={escolhida ? (ordem === "asc" ? "Ordenado do menor para o maior — clique para inverter" : "Ordenado do maior para o menor — clique para voltar à ordem da agenda") : "Ordenar por esta coluna"}
        className={`inline-flex items-center gap-1 uppercase tracking-[0.1em] transition hover:text-rvd-plum ${escolhida ? "text-rvd-plum" : ""}`}
      >
        {children}
        {escolhida ? <ChevronUp className={`size-3 transition-transform ${ordem === "desc" ? "rotate-180" : ""}`} /> : <ChevronsUpDown className="size-3 opacity-40" />}
      </button>
    </th>
  );
}

/** Quantas mensagens a nota tem ao todo, e quantas ainda não foram lidas. */
type ContagemDeMensagens = { total: number; naoLidas: number };

/** O que o ícone da conversa diz ao passar o mouse. */
/** O mesmo rótulo para a conversa interna, que o fornecedor não vê. */
function rotuloDaTratativa(tratativas?: ContagemDeMensagens): string {
  const base = "Conversa da tratativa — interna, o fornecedor não vê";
  if (!tratativas?.total) return base;
  const quantas = `${tratativas.total} ${tratativas.total === 1 ? "observação" : "observações"}`;
  return `${base} · ${quantas}${tratativas.naoLidas > 0 ? ` — ${tratativas.naoLidas} sem ler` : ""}`;
}

function rotuloDaConversa(mensagens?: ContagemDeMensagens): string {
  if (!mensagens?.total) return "Conversar sobre esta nota";
  const quantas = `${mensagens.total} ${mensagens.total === 1 ? "mensagem" : "mensagens"}`;
  return mensagens.naoLidas > 0 ? `${quantas} — ${mensagens.naoLidas} sem ler` : `${quantas} — todas lidas`;
}

/**
 * Um ícone de ação da linha — ou só o sinal, quando quem olha não age.
 *
 * `somenteLeitura` mantém a marca à vista para quem precisa da informação mas
 * não executa o passo: esconder o ícone tiraria dele um dado que ele usa, e
 * deixá-lo clicável prometeria uma ação que o servidor vai recusar.
 */
function ActionIcon({ label, icon: Icon, onClick, confirmed = false, somenteLeitura = false, contagem = 0, novas = 0 }: { label: string; icon: typeof FileText; onClick: () => void; confirmed?: boolean; somenteLeitura?: boolean; contagem?: number; novas?: number }) {
  const cor = confirmed ? "bg-emerald-100 text-emerald-700" : "";
  // Ícone com borda e na cor da marca: solto e cinza, ele sumia na linha e
  // ninguém achava a ação.
  if (somenteLeitura) return <span title={label} className={`rounded-lg border border-line p-1.5 ${cor || "text-ink-faint"}`}><Icon className="size-[18px]" /></span>;
  return (
    <button onClick={onClick} title={label} aria-label={label} className={`relative rounded-lg border p-1.5 shadow-sm transition ${confirmed ? `${cor} border-emerald-300 hover:bg-emerald-100` : "border-line bg-surface text-rvd-plum hover:border-rvd-plum hover:bg-rvd-plum-pale"}`}>
      <Icon className="size-[18px]" />
      {/* O número em cima do ícone, e não ao lado: a coluna de ações é estreita
          e mais um elemento na fila empurraria os outros para fora dela.
          O número é o total e não some ao abrir a conversa — some só o
          vermelho. Uma nota que já teve tratativa nunca volta a parecer muda. */}
      {contagem > 0 && (
        <span className={`absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-extrabold leading-none text-white ring-2 ring-surface ${novas > 0 ? "bg-state-stop" : "bg-rvd-plum"}`}>
          {contagem > 99 ? "99+" : contagem}
        </span>
      )}
    </button>
  );
}
/**
 * O que o planejamento vê no lugar dos botões.
 *
 * A coluna não pode ficar vazia — vazio parece tela quebrada. Em vez do botão,
 * a frase diz de quem é o próximo passo, que é a informação que o planejador
 * precisa daquela linha.
 */
function AguardandoOperador({ texto }: { texto: string }) {
  return <span className="whitespace-nowrap text-xs font-bold text-ink-faint">{texto}</span>;
}

function PrimaryAction({ status, canConfirm, podeResgatar, podeAgir, onSchedule, onUpdate, onRescue, onFinalize, onRejeitar }: { status: PortalStatus; canConfirm: boolean; podeResgatar: boolean; podeAgir: boolean; onSchedule: () => void; onUpdate: (status: Exclude<PortalStatus, "pending">, reason?: string) => void; onRescue: () => void; onFinalize: () => void; onRejeitar: () => void }) { const buttonClass = "h-9 shrink-0 rounded-xl px-3 text-xs font-bold";
  // Quem só consulta lê o estado da nota e não recebe botão nenhum: o servidor
  // recusaria a ação, e oferecer o que vai ser negado é pior que não oferecer.
  if (!podeAgir) return <AguardandoOperador texto={statusCopy[status]} />; if (status === "pending") return <div className="flex justify-end gap-2"><Button onClick={onSchedule} className={`${buttonClass} bg-brand text-white hover:bg-brand`}>{canConfirm ? "Agendar" : "Sugerir data"}</Button>{canConfirm && <Button onClick={onRejeitar} variant="ghost" className={`${buttonClass} border border-line text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum`}>Rejeitar</Button>}</div>; if (status === "scheduled") return canConfirm ? <div className="flex justify-end gap-2"><Button onClick={() => onUpdate("received")} className={`${buttonClass} bg-brand text-white hover:bg-brand`}>Receber</Button><Button onClick={onSchedule} variant="ghost" className={`${buttonClass} border border-line text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum`}>Reagendamento</Button><Button onClick={onRejeitar} variant="ghost" className={`${buttonClass} border border-line text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum`}>Rejeitar</Button></div> : <AguardandoOperador texto="Aguardando recebimento" />; if (status === "received") return canConfirm ? <Button onClick={onFinalize} className={`${buttonClass} bg-brand text-white hover:bg-brand`}>Concluir</Button> : <AguardandoOperador texto="Aguardando lançamento" />; if (status === "backlog") return <span className="whitespace-nowrap text-xs font-bold text-rvd-plum">Em tratativa</span>; if (status === "rejected") return podeResgatar ? <Button onClick={onRescue} className={`${buttonClass} bg-rvd-blue text-rvd-plum hover:bg-rvd-blue-pale`}><RefreshCw className="size-3.5" />Resgatar</Button> : <AguardandoOperador texto="Recusada" />; return <span className="text-xs font-bold text-rvd-plum">Consulta</span>; }

type ScheduleSuggestion = { id: number; suggestedFor: Date; notes: string | null; supplierName: string | null; createdByRole?: string | null; createdAt: Date | string };

/**
 * De quem é a sugestão. Sem isso o Operador lê "sugestão do fornecedor" numa
 * data que o planejador propôs — e aceita achando que é pedido de quem entrega.
 */
function suggestionAuthor(suggestion: ScheduleSuggestion, fallback: string | null | undefined) {
  // Pelo lado, e não pelo cargo: o administrador que cobre o planejamento
  // propõe pela casa, e a linha precisa dizer isso — foi para não confundir
  // com pedido de quem entrega que esta distinção existe.
  if (ehDoPlanejamento(suggestion)) {
    const papel = suggestion.createdByRole === "planejador" ? "Planejador" : "Administrador";
    return { label: `Sugestão do planejamento · ${papel}`, name: suggestion.supplierName || papel };
  }
  return { label: "Sugestão do fornecedor", name: suggestion.supplierName || fallback || "Fornecedor" };
}

/**
 * Uma entrega já marcada deste fornecedor, numa linha só.
 *
 * A lista identificava cada uma pelo `serviceType`, que numa nota de XML é a
 * descrição inteira do produto — "SERINGA INSUL 100 C/AG 13X0,33MM 29G
 * SAFETYGLIDE BD(100) LOTE: 5321099 DT VAL: 3". Um parágrafo por linha, na
 * largura de uma coluna: a janela virava uma parede de texto e o operador
 * perdia justamente o que veio ver, que é o dia e a hora que já estão ocupados.
 */
function EntregaJaMarcada({ entrega }: { entrega: { id: number; invoiceNumber?: string | null; serviceType: string; scheduledFor: Date; status: string } }) {
  const quando = new Date(entrega.scheduledFor);
  const rotulo = entrega.invoiceNumber ? `NF ${entrega.invoiceNumber}` : entrega.serviceType;
  return (
    <li className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 first:border-t-0">
      <div className="min-w-0">
        <p className="font-display text-sm font-extrabold text-ink">
          {quando.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} · {quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
        </p>
        {/* A descrição completa fica no hover: cabe na linha sem esconder o dado. */}
        <p title={entrega.serviceType} className="truncate text-xs text-ink-soft">{rotulo}</p>
      </div>
      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${entrega.status === "received" ? "bg-rvd-lilac-blue text-rvd-plum" : "bg-rvd-plum-pale text-rvd-plum"}`}>{entrega.status === "received" ? "Recebido" : "Agendado"}</span>
    </li>
  );
}

function ScheduleDialog({ item, open, onOpenChange, date, time, onDate, onTime, onConfirm, loading, activeAppointments, suggestions, acceptedSuggestionId, onAcceptSuggestion }: { item: Appointment | null; open: boolean; onOpenChange: (open: boolean) => void; date: string; time: string; onDate: (value: string) => void; onTime: (value: string) => void; onConfirm: () => void; loading: boolean; activeAppointments: { id: number; invoiceNumber?: string | null; serviceType: string; scheduledFor: Date; status: string }[]; suggestions: ScheduleSuggestion[]; acceptedSuggestionId?: number; onAcceptSuggestion: (suggestion: ScheduleSuggestion) => void }) {
  // O estoque desta unidade está fechado no dia escolhido? O servidor recusa de
  // qualquer jeito; aqui o balcão descobre antes de clicar, e com o motivo.
  const paradaEscolhida = date && time ? paradaNoDia(item?.recipientCnpj, new Date(`${date}T${time}:00`)) : null;
  const paradaDaNota = paradaDaUnidade(item?.recipientCnpj);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-3rem)] w-[calc(100%-2rem)] !max-w-4xl overflow-y-auto rounded-[2rem] border border-line bg-surface p-0 shadow-2xl sm:!max-w-4xl">
        <DialogHeader className="border-b border-line px-7 py-6">
          <DialogTitle className="font-display text-2xl font-extrabold text-ink">Agendar recebimento</DialogTitle>
          <DialogDescription className="text-[13px] text-rvd-plum">
            {item?.invoiceNumber ? `NF ${item.invoiceNumber} · ` : ""}
            {item?.invoiceSupplierName || item?.supplierName || "Fornecedor não informado"}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-7 px-7 py-6 md:grid-cols-2">
          <section>
            {suggestions.length > 0 && (
              <div className="mb-6">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-ink-faint">Sugestões recebidas</p>
                <div className="mt-2 space-y-2">
                  {/* A do planejamento vem primeiro e já entra aplicada: é a
                      data que enxerga a doca inteira, e não uma entrega só. */}
                  {[...suggestions].sort(compararSugestoes).map(suggestion => {
                    const autor = suggestionAuthor(suggestion, item?.supplierName);
                    const aplicada = acceptedSuggestionId === suggestion.id;
                    const prioritaria = ehDoPlanejamento(suggestion);
                    return (
                      <article key={suggestion.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3 ${aplicada ? "border-rvd-plum bg-rvd-plum-pale" : prioritaria ? "border-rvd-plum/40 bg-surface" : "border-line bg-sunken"}`}>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-extrabold text-ink">
                            {formatAppointmentDate(suggestion.suggestedFor)}
                            {prioritaria && <span className="ml-2 rounded bg-rvd-plum px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-white">Prioridade</span>}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-ink-soft">{autor.label.toLowerCase()} · {autor.name}{suggestion.notes ? ` · ${suggestion.notes}` : ""}</p>
                        </div>
                        <Button type="button" onClick={() => onAcceptSuggestion(suggestion)} disabled={aplicada} className={`h-9 shrink-0 rounded-xl px-3 text-xs font-bold ${aplicada ? "bg-rvd-plum-pale text-rvd-plum hover:bg-rvd-plum-pale" : "bg-brand text-white hover:bg-brand"}`}>
                          {aplicada ? "Aplicada" : "Usar esta"}
                        </Button>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Só a parada da unidade desta nota: o inventário do Hospital não
                é assunto de quem está marcando uma entrega da Maternidade. */}
            {paradaDaNota && <AvisoDeParada paradas={[paradaDaNota]} className="mb-5" />}

            <div>
              <Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Data</Label>
              <Input type="date" value={date} onChange={event => onDate(event.target.value)} className="mt-2 h-11 border-line bg-surface text-rvd-plum" />
            </div>
            <div className="mt-4">
              <Label className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Horário</Label>
              <SeletorDeHorario data={date} valor={time} onEscolher={onTime} appointmentId={item?.id} podeOcupar semTrava className="mt-2" />
            </div>
            {paradaEscolhida && (
              <p className="mt-3 rounded-xl bg-state-stop-bg px-3 py-2 text-xs font-bold leading-5 text-state-stop">
                {motivoDaRecusa(paradaEscolhida, new Date(`${date}T${time}:00`))}
              </p>
            )}
          </section>

          <aside className="min-w-0">
            <div className="flex items-start gap-2">
              <CalendarDays className="mt-0.5 size-4 shrink-0 text-rvd-plum" />
              <div>
                <h3 className="text-sm font-extrabold text-ink">Entregas já marcadas deste fornecedor</h3>
                <p className="text-xs leading-5 text-ink-soft">Quando der, agrupe na mesma janela.</p>
              </div>
            </div>
            {activeAppointments.length ? (
              <ul className="mt-3 max-h-64 overflow-y-auto rounded-2xl border border-line">
                {activeAppointments.map(entrega => <EntregaJaMarcada key={entrega.id} entrega={entrega} />)}
              </ul>
            ) : (
              <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-ink-soft">Este fornecedor não tem outras entregas marcadas.</p>
            )}
          </aside>
        </div>

        <div className="flex justify-end gap-3 border-t border-line px-7 py-5">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button>
          <Button onClick={onConfirm} disabled={loading || Boolean(paradaEscolhida)} className="h-11 rounded-xl bg-brand px-5 font-bold text-white hover:bg-brand disabled:opacity-60">{loading ? "Confirmando..." : "Confirmar agendamento"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function PreNoteConfirmDialog({ item, open, onOpenChange, onConfirm, loading }: { item: Appointment | null; open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void; loading: boolean }) { return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-md overflow-hidden rounded-[2rem] !border !border-line !bg-surface p-0 shadow-2xl"><div className="bg-surface p-7"><div className="flex items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700"><ClipboardCheck className="size-5" /></span><div><DialogTitle className="font-display text-xl font-extrabold text-ink">Confirmar pré-nota</DialogTitle><DialogDescription className="mt-1 text-rvd-plum">Nota {item?.invoiceNumber || "não identificada"}</DialogDescription></div></div><p className="mt-6 text-sm font-medium text-rvd-plum">A pré-nota foi realizada no sistema?</p><div className="mt-7 flex gap-3"><Button variant="ghost" onClick={() => onOpenChange(false)} className="h-11 flex-1 rounded-xl border border-line bg-surface font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button><Button onClick={onConfirm} disabled={loading} className="h-11 flex-1 rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-700">{loading ? "Confirmando..." : "Confirmar"}</Button></div></div></DialogContent></Dialog>; }

/**
 * O planejador propõe uma data em vez de marcá-la. O pedido entra na mesma fila
 * das sugestões do fornecedor, e é lá que o Operador o encontra na hora de
 * agendar — nada de um canal paralelo que ninguém olha.
 */
function SuggestDialog({ item, open, onOpenChange, date, time, notes, onDate, onTime, onNotes, urgente, onUrgente, motivoUrgencia, onMotivoUrgencia, onConfirm, loading }: { item: Appointment | null; open: boolean; onOpenChange: (open: boolean) => void; date: string; time: string; notes: string; onDate: (value: string) => void; onTime: (value: string) => void; onNotes: (value: string) => void; urgente: boolean; onUrgente: (value: boolean) => void; motivoUrgencia: string; onMotivoUrgencia: (value: string) => void; onConfirm: () => void; loading: boolean }) {
  // As outras notas deste fornecedor que já têm data. Quem propõe uma data sem
  // ver isto marca quinta-feira para um fornecedor que já vem na terça — duas
  // viagens onde cabia uma.
  const entregas = trpc.appointments.activeForSupplier.useQuery(
    { supplierId: item?.supplierId ?? 1 },
    { enabled: open && Boolean(item?.supplierId) },
  );
  const outras = (entregas.data ?? []).filter(entrega => entrega.id !== item?.id);
  // A sugestão também esbarra no estoque fechado: deixar propor um dia que o
  // balcão vai ter de recusar só adia o problema, e com uma ida e volta a mais.
  const paradaEscolhida = date && time ? paradaNoDia(item?.recipientCnpj, new Date(`${date}T${time}:00`)) : null;
  const paradaDaNota = paradaDaUnidade(item?.recipientCnpj);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[calc(100%-1rem)] rounded-[2rem] border-line bg-surface p-7 sm:!max-w-3xl">
      <DialogHeader>
        <DialogTitle className="font-display text-2xl font-extrabold text-ink">Sugerir data de recebimento</DialogTitle>
        <DialogDescription className="text-rvd-plum">{item?.invoiceNumber ? `Nota ${item.invoiceNumber}` : "Nota sem número"} · {item?.invoiceSupplierName || item?.supplierName || "Fornecedor"}</DialogDescription>
      </DialogHeader>
      <div className="mt-5 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <p className="rounded-2xl bg-sunken p-4 text-sm leading-6 text-ink-soft">A data vai para o Operador como sugestão. O agendamento só passa a valer depois que ele aceitar.</p>
          {paradaDaNota && <AvisoDeParada paradas={[paradaDaNota]} className="mt-5" />}
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div><Label className="font-bold text-rvd-plum">Data</Label><Input type="date" value={date} onChange={event => onDate(event.target.value)} className="mt-2 h-12 border-line bg-surface text-rvd-plum" /></div>
              <div className="sm:col-span-2"><Label className="font-bold text-rvd-plum">Horário</Label><SeletorDeHorario data={date} valor={time} onEscolher={onTime} appointmentId={item?.id} podeOcupar semTrava className="mt-2" /></div>
            </div>
            {paradaEscolhida && (
              <p className="rounded-xl bg-state-stop-bg px-3 py-2 text-xs font-bold leading-5 text-state-stop">
                {motivoDaRecusa(paradaEscolhida, new Date(`${date}T${time}:00`))}
              </p>
            )}
            <div>
              <Label className="font-bold text-rvd-plum">Motivo <span className="font-normal text-ink-soft">(opcional)</span></Label>
              <Textarea value={notes} onChange={event => onNotes(event.target.value)} placeholder="Ex.: doca livre na manhã de terça." className="mt-2 min-h-24 border-line bg-surface text-rvd-plum" />
            </div>
            {/* A urgência é pedida aqui porque é aqui que o planejamento
                descobre que a nota não pode esperar — pedir a data e marcar a
                urgência em duas telas separadas fazia a segunda ser esquecida. */}
            <div className="rounded-2xl border border-line p-4">
              <button type="button" role="switch" aria-checked={urgente} onClick={() => onUrgente(!urgente)} className="flex w-full items-center gap-3 text-left">
                <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${urgente ? "bg-state-stop" : "bg-line"}`}><span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${urgente ? "left-[1.375rem]" : "left-0.5"}`} /></span>
                <span>
                  <span className="block text-sm font-bold text-ink">Marcar como urgente</span>
                  <span className="block text-xs leading-4 text-ink-soft">A nota passa a aparecer na frente da fila, com selo na linha.</span>
                </span>
              </button>
              {urgente && (
                <Input
                  value={motivoUrgencia}
                  onChange={event => onMotivoUrgencia(event.target.value)}
                  maxLength={255}
                  placeholder="Por que é urgente? Ex.: estoque zerado na maternidade."
                  className="mt-3 h-11 border-line bg-surface text-rvd-plum"
                />
              )}
            </div>
          </div>
        </div>
        <aside className="min-w-0">
          <div className="flex items-start gap-2">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-rvd-plum" />
            <div>
              <h3 className="text-sm font-extrabold text-ink">Notas deste fornecedor já com data</h3>
              <p className="text-xs leading-5 text-ink-soft">Quando der, proponha a mesma janela e o caminhão vem uma vez só.</p>
            </div>
          </div>
          {entregas.isLoading ? (
            <p className="mt-3 rounded-2xl bg-sunken px-4 py-6 text-center text-xs font-bold text-rvd-plum">Consultando...</p>
          ) : outras.length ? (
            <ul className="mt-3 max-h-72 overflow-y-auto rounded-2xl border border-line">
              {outras.map(entrega => <EntregaJaMarcada key={entrega.id} entrega={entrega} />)}
            </ul>
          ) : (
            <p className="mt-3 rounded-2xl bg-sunken px-4 py-6 text-center text-xs leading-5 text-ink-soft">Nenhuma outra nota deste fornecedor com data marcada.</p>
          )}
        </aside>
      </div>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={() => onOpenChange(false)} className="font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button>
        <Button onClick={onConfirm} disabled={loading || Boolean(paradaEscolhida)} className="h-12 rounded-xl bg-brand px-5 font-bold text-white hover:bg-brand disabled:opacity-60">{loading ? "Enviando..." : "Enviar sugestão"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}

/**
 * Fechamento do recebimento. São dois desfechos, e eles ficam lado a lado
 * porque a escolha é uma só: deu certo — e então o MIRO do SAP é o que prova
 * isso — ou travou, e a nota volta para o backlog em vez de ser concluída no
 * escuro.
 *
 * O MIRO é pedido aqui porque é o único momento em que quem lançou está com o
 * número na tela. Depois a nota sai da lista e ninguém volta para preencher.
 */
function FinalizeDialog({ item, open, onOpenChange, mode, onMode, miro, onMiro, note, onNote, reason, onReason, onConfirm, loading }: { item: Appointment | null; open: boolean; onOpenChange: (open: boolean) => void; mode: "sucesso" | "problema"; onMode: (value: "sucesso" | "problema") => void; miro: string; onMiro: (value: string) => void; note: string; onNote: (value: string) => void; reason: string; onReason: (value: string) => void; onConfirm: () => void; loading: boolean }) {
  const cardClass = (active: boolean) => `flex flex-1 flex-col items-center gap-2 rounded-2xl border px-4 py-5 text-sm font-bold transition ${active ? "border-rvd-plum bg-brand text-white" : "border-line bg-sunken text-ink-soft hover:bg-rvd-plum-pale hover:text-rvd-plum"}`;
  const digitosDoMiro = miro.replace(/\D/g, "");
  const miroValido = digitosDoMiro.length === MIRO_DIGITS;
  // O que a empresa da nota usa: MIRO e backlog são da Amil. Para a RVD e a
  // LLT a finalização é só "deu certo" — sem número e sem a opção de problema.
  const recursos = recursosDaNota(item?.recipientCnpj);
  const podeConfirmar = mode === "sucesso" ? !recursos.temMiro || miroValido : Boolean(reason) && Boolean(note.trim());
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-lg rounded-[2rem] border-line bg-surface p-7"><DialogHeader><DialogTitle className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink"><CheckCircle2 className="size-6 text-rvd-plum" />Finalizar recebimento</DialogTitle><DialogDescription className="text-rvd-plum">{item?.invoiceNumber ? `Nota ${item.invoiceNumber}` : "Nota sem número"} · confirme o resultado da operação.</DialogDescription></DialogHeader>
    <div className="mt-6 flex gap-3"><button type="button" onClick={() => onMode("sucesso")} className={cardClass(mode === "sucesso")} aria-pressed={mode === "sucesso"}><CheckCircle2 className="size-5" />Sucesso</button>{recursos.temBacklog && <button type="button" onClick={() => onMode("problema")} className={cardClass(mode === "problema")} aria-pressed={mode === "problema"}><AlertTriangle className="size-5" />Problema / Backlog</button>}</div>
    {mode === "sucesso" && !recursos.temMiro ? <div className="mt-6 rounded-2xl border border-line bg-canvas p-5">
        <p className="text-sm font-bold text-ink">Concluir o recebimento desta nota.</p>
        <p className="mt-1 text-xs leading-5 text-ink-soft">Esta nota não passa pelo SAP, então não há número MIRO a informar. O recebimento fica registrado no histórico.</p>
      </div>
      : mode === "sucesso" ? <div className="mt-6 rounded-2xl border border-line bg-canvas p-5">
        <Label htmlFor="miro" className="text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">Número MIRO (SAP) *</Label>
        <Input id="miro" value={miro} onChange={event => onMiro(event.target.value)} inputMode="numeric" maxLength={14} placeholder="0000000000" aria-required aria-invalid={!miroValido && digitosDoMiro.length > 0} className={`mt-2 h-12 bg-surface font-mono text-lg text-rvd-plum ${miroValido ? "border-state-go" : digitosDoMiro.length ? "border-state-stop" : "border-line"}`} />
        {/* O MIRO é o que fecha a nota contra o SAP: sem ele a conclusão é só
            uma marcação na tela. Em vez de deixar clicar e recusar depois, o
            botão só libera com os dez dígitos, e o campo vai dizendo quanto
            falta. */}
        <p className={`mt-2 text-xs font-bold ${miroValido ? "text-state-go" : digitosDoMiro.length ? "text-state-stop" : "text-ink-soft"}`}>
          {miroValido ? "MIRO válido." : digitosDoMiro.length ? `Faltam ${MIRO_DIGITS - digitosDoMiro.length} dígito(s) — o MIRO tem exatamente ${MIRO_DIGITS}.` : `Obrigatório: exatamente ${MIRO_DIGITS} dígitos numéricos.`}
        </p>
      </div>
      : <div className="mt-6 space-y-4 rounded-2xl border border-line bg-canvas p-5">
          <div>
            <Label htmlFor="finalize-reason" className="text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">Motivo *</Label>
            <select id="finalize-reason" value={reason} onChange={event => onReason(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-rvd-plum focus:outline-none focus:ring-2 focus:ring-rvd-blue">
              <option value="">Selecione um motivo...</option>
              {MOTIVOS_DE_BACKLOG.map(motivo => <option key={motivo.codigo} value={motivo.codigo}>{motivo.rotulo}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="finalize-note" className="text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">O que houve? *</Label>
            <Textarea id="finalize-note" value={note} onChange={event => onNote(event.target.value)} placeholder="Descreva o que houve de errado..." className="mt-2 min-h-24 border-line bg-surface text-rvd-plum" />
            <p className="mt-2 text-xs text-ink-soft">A nota vai para o Backlog e fica lá até o Planejador tratar. É este texto que ele lê primeiro.</p>
          </div>
        </div>}
    <div className="mt-7 flex justify-end gap-3"><Button variant="ghost" onClick={() => onOpenChange(false)} className="font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button><Button onClick={onConfirm} disabled={loading || !podeConfirmar} title={podeConfirmar ? undefined : mode === "sucesso" ? "Informe o número MIRO para concluir" : "Escolha o motivo e descreva o que houve"} className="h-12 rounded-xl bg-brand px-5 font-bold text-white hover:bg-brand disabled:cursor-not-allowed disabled:opacity-50">{loading ? "Confirmando..." : mode === "sucesso" ? "Confirmar finalização" : "Enviar para o backlog"}</Button></div>
  </DialogContent></Dialog>;
}

/**
 * A barra de páginas.
 *
 * Antes a tabela tinha um "carregar mais" que empilhava linhas: para chegar à
 * nota do meio do acervo era preciso clicar dezenas de vezes e rolar tudo. Com
 * páginas numeradas, ir da 1 para a 7 é um clique — e a barra diz sempre quais
 * linhas estão à vista, do total.
 */
function BarraDePaginas({ pagina, totalDePaginas, total, primeira, ultima, onPagina }: { pagina: number; totalDePaginas: number; total: number; primeira: number; ultima: number; onPagina: (pagina: number) => void }) {
  const botao = "inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
      <p className="text-xs text-ink-soft">Mostrando <strong className="font-extrabold text-ink">{primeira}–{ultima}</strong> de <strong className="font-extrabold text-ink">{total}</strong> nota(s)</p>
      {/* Com uma página só, os botões não têm para onde levar — mas a contagem
          continua valendo, e é ela que responde "quantas são ao todo". */}
      {totalDePaginas > 1 && <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => onPagina(pagina - 1)} disabled={pagina <= 1} className={`${botao} border border-line text-rvd-plum hover:bg-rvd-plum-pale`}>Anterior</button>
        {numerosDasPaginas(pagina, totalDePaginas).map((numero, indice) => numero === "vazio"
          ? <span key={`vazio-${indice}`} className="px-1 text-xs font-bold text-ink-faint">…</span>
          : <button key={numero} type="button" onClick={() => onPagina(numero)} aria-current={numero === pagina ? "page" : undefined} className={`${botao} ${numero === pagina ? "bg-brand text-white" : "border border-line text-rvd-plum hover:bg-rvd-plum-pale"}`}>{numero}</button>)}
        <button type="button" onClick={() => onPagina(pagina + 1)} disabled={pagina >= totalDePaginas} className={`${botao} border border-line text-rvd-plum hover:bg-rvd-plum-pale`}>Próxima</button>
      </div>}
    </div>
  );
}

/**
 * Uma pergunta antes de um clique que custa caro.
 *
 * Serve tanto para dar baixa numa nota quanto para desfazer uma — em ambos os
 * casos o que a pessoa precisa ver antes de confirmar é qual nota é, e o que
 * acontece com ela depois. Por isso a NF e a consequência vêm escritas, em vez
 * de um "tem certeza?" solto.
 */
/**
 * Recusar uma nota, dizendo por quê.
 *
 * O sistema gravava sempre "Recusado pelo operador": o relatório de recusas
 * virava uma coluna de frases iguais, e não dava para cobrar de ninguém o que
 * não se sabe. Os motivos são os que a doca encontra de verdade, e a descrição
 * é opcional — exigir texto em toda recusa faria a operação escrever "x" para
 * o botão liberar.
 */
function RecusaDialog({ item, aberto, onFechar, carregando, onConfirmar }: { item: Appointment | null; aberto: boolean; onFechar: () => void; carregando: boolean; onConfirmar: (motivo: string, codigo: string) => void }) {
  const [codigo, setCodigo] = useState("");
  const [descricao, setDescricao] = useState("");
  // Cada nota começa do zero: o motivo da anterior não pode vir marcado na
  // seguinte, que é como uma recusa ganha o motivo errado.
  useEffect(() => {
    if (aberto) {
      setCodigo("");
      setDescricao("");
    }
  }, [aberto]);

  const faltaDescricao = recusaExigeDescricao(codigo) && !descricao.trim();
  const podeConfirmar = Boolean(codigo) && !faltaDescricao;

  return (
    <Dialog open={aberto} onOpenChange={valor => !valor && onFechar()}>
      <DialogContent className="w-[calc(100%-1rem)] rounded-[1.5rem] !border !border-line !bg-surface p-0 sm:!max-w-lg">
        <DialogHeader className="border-b border-line px-6 py-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-state-stop-bg text-state-stop"><XCircle className="size-5" /></span>
            <div>
              <DialogTitle className="font-display text-lg font-extrabold text-ink">Rejeitar esta nota?</DialogTitle>
              <DialogDescription className="mt-0.5 text-[13px] font-bold text-rvd-plum">
                {item ? `NF ${item.invoiceNumber || "não identificada"} · ${item.invoiceSupplierName || item.supplierName || "Fornecedor"}` : ""}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto px-6 py-5">
          <p className="text-[13px] leading-5 text-ink-soft">A nota sai da fila e o fornecedor passa a vê-la como recusada. Dá para voltar atrás: nota rejeitada ganha o botão Resgatar.</p>
          <Label className="mt-5 block text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">Motivo da recusa *</Label>
          <div className="mt-3 grid gap-2">
            {MOTIVOS_DE_RECUSA.map(motivo => {
              const escolhido = codigo === motivo.codigo;
              return (
                <button
                  key={motivo.codigo}
                  type="button"
                  onClick={() => setCodigo(motivo.codigo)}
                  aria-pressed={escolhido}
                  className={`rounded-xl border px-4 py-2.5 text-left transition ${escolhido ? "border-rvd-plum bg-rvd-plum-pale" : "border-line bg-surface hover:bg-sunken"}`}
                >
                  <span className={`block text-[13px] font-bold ${escolhido ? "text-rvd-plum" : "text-ink"}`}>{motivo.rotulo}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-ink-soft">{motivo.quando}</span>
                </button>
              );
            })}
          </div>
          <Label htmlFor="recusa-descricao" className="mt-5 block text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">
            Detalhe {recusaExigeDescricao(codigo) ? "*" : "(opcional)"}
          </Label>
          <Textarea
            id="recusa-descricao"
            value={descricao}
            onChange={evento => setDescricao(evento.target.value)}
            maxLength={500}
            placeholder="O que aconteceu, em uma frase."
            className="mt-2 min-h-20 border-line bg-surface text-rvd-plum"
          />
        </div>
        <footer className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">
          <Button type="button" variant="ghost" onClick={onFechar} className="font-bold text-ink-soft hover:bg-sunken">Cancelar</Button>
          <Button
            type="button"
            onClick={() => onConfirmar(textoDaRecusa(codigo, descricao), codigo)}
            disabled={carregando || !podeConfirmar}
            title={podeConfirmar ? undefined : faltaDescricao ? "Descreva o motivo" : "Escolha o motivo da recusa"}
            className="h-10 rounded-xl bg-state-stop px-5 text-sm font-bold text-white hover:bg-state-stop disabled:cursor-not-allowed disabled:opacity-50"
          >
            {carregando ? "Rejeitando..." : "Rejeitar a nota"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmacaoDialog({ aberto, onFechar, icone: Icone, titulo, descricao, corpo, rotulo, carregando, perigo = false, onConfirmar }: { aberto: boolean; onFechar: () => void; icone: typeof ClipboardCheck; titulo: string; descricao: string; corpo: string; rotulo: string; carregando: boolean; perigo?: boolean; onConfirmar: () => void }) {
  return (
    <Dialog open={aberto} onOpenChange={valor => !valor && onFechar()}>
      <DialogContent className="w-[calc(100%-1rem)] rounded-[1.5rem] !border !border-line !bg-surface p-0 sm:max-w-md">
        <DialogHeader className="border-b border-line px-6 py-5">
          <div className="flex items-start gap-3">
            <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${perigo ? "bg-state-stop-bg text-state-stop" : "bg-rvd-plum-pale text-rvd-plum"}`}><Icone className="size-5" /></span>
            <div>
              <DialogTitle className="font-display text-lg font-extrabold text-ink">{titulo}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[13px] font-bold text-rvd-plum">{descricao}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <p className="px-6 py-5 text-[13px] leading-5 text-ink-soft">{corpo}</p>
        <footer className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">
          <Button type="button" variant="ghost" onClick={onFechar} className="font-bold text-ink-soft hover:bg-sunken">Cancelar</Button>
          <Button type="button" onClick={onConfirmar} disabled={carregando} className={`h-10 rounded-xl px-5 text-sm font-bold text-white ${perigo ? "bg-state-stop hover:bg-state-stop" : "bg-brand hover:bg-brand"}`}>{carregando ? "Aguarde..." : rotulo}</Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Devolver ao backlog uma nota que já tinha sido concluída.
 *
 * Fechar a nota é afirmar que a divergência acabou. Quando não acabou — o MIRO
 * lançado não resolvia, ou o problema voltou —, ela tem que voltar para quem
 * trata divergência, e não para o começo da fila: o caminhão já veio, a carga
 * já entrou, o que falta é o acerto.
 *
 * O motivo é obrigatório porque é o enunciado do problema. O planejador que
 * abre a fila amanhã não estava nesta conversa, e "voltou para o backlog" sem
 * motivo é uma nota que ninguém sabe por onde pegar.
 */
function VoltarParaBacklogDialog({ item, aberto, onFechar, carregando, onConfirmar }: { item: Appointment | null; aberto: boolean; onFechar: () => void; carregando: boolean; onConfirmar: (codigo: string, descricao: string) => void }) {
  const [codigo, setCodigo] = useState("");
  const [descricao, setDescricao] = useState("");
  // Cada nota começa do zero: o motivo da anterior não pode vir marcado na
  // seguinte, que é como uma nota ganha o motivo da vizinha.
  useEffect(() => {
    if (aberto) {
      setCodigo("");
      setDescricao("");
    }
  }, [aberto]);

  return (
    <Dialog open={aberto} onOpenChange={valor => !valor && onFechar()}>
      <DialogContent className="w-[calc(100%-1rem)] rounded-[1.5rem] !border !border-line !bg-surface p-0 sm:!max-w-lg">
        <DialogHeader className="border-b border-line px-6 py-5">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-state-stop-bg text-state-stop"><AlertTriangle className="size-5" /></span>
            <div>
              <DialogTitle className="font-display text-lg font-extrabold text-ink">Devolver esta nota ao backlog?</DialogTitle>
              <DialogDescription className="mt-0.5 text-[13px] font-bold text-rvd-plum">
                {item ? `NF ${item.invoiceNumber || "não identificada"} · ${item.invoiceSupplierName || item.supplierName || "Fornecedor"}` : ""}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto px-6 py-5">
          <p className="text-[13px] leading-5 text-ink-soft">
            A nota sai de Concluída e entra na fila do planejamento. O número MIRO é apagado — uma nota em backlog não está lançada no SAP —, e o que ela tinha fica no histórico. O recebimento continua: a carga chegou mesmo.
          </p>
          <Label className="mt-5 block text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">Motivo do backlog *</Label>
          <div className="mt-3 grid gap-2">
            {MOTIVOS_DE_BACKLOG.map(motivo => {
              const escolhido = codigo === motivo.codigo;
              return (
                <button
                  key={motivo.codigo}
                  type="button"
                  onClick={() => setCodigo(motivo.codigo)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-[13px] font-bold transition ${escolhido ? "border-rvd-plum bg-rvd-plum-pale text-rvd-plum" : "border-line bg-surface text-ink-soft hover:border-rvd-plum"}`}
                >
                  {motivo.rotulo}
                </button>
              );
            })}
          </div>
          <Label className="mt-5 block text-xs font-bold uppercase tracking-[0.14em] text-ink-faint">O que houve</Label>
          <textarea
            value={descricao}
            onChange={evento => setDescricao(evento.target.value)}
            rows={3}
            maxLength={500}
            placeholder="O que o planejamento precisa saber para retomar esta nota..."
            className="mt-2 w-full resize-none rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-rvd-plum"
          />
        </div>
        <div className="flex justify-end gap-3 border-t border-line px-6 py-4">
          <Button variant="ghost" onClick={onFechar} className="font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button>
          <Button
            onClick={() => onConfirmar(codigo, descricao.trim())}
            disabled={carregando || !codigo}
            title={codigo ? undefined : "Escolha o motivo do backlog"}
            className="h-11 rounded-xl bg-brand px-5 font-bold text-white hover:bg-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            {carregando ? "Devolvendo..." : "Devolver ao backlog"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
