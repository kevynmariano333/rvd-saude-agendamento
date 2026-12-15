import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { generateReceiptCertificatePdf } from "@/lib/receiptCertificatePdf";
import AvisoDeParada from "@/components/AvisoDeParada";
import { motivoDaRecusa, paradaNoDia, paradasQueVemAi } from "@shared/paradaDoEstoque";
import { getAppointmentMomentForDisplay, hasConfirmedAppointmentMoment, type PortalStatus, formatAppointmentDate, statusCopy, homePathFor, type PortalRole } from "@/lib/portal";
import { trpc } from "@/lib/trpc";
import { avisoDaEntrega, CAMPOS_DO_OPERADOR } from "@shared/operadorLogistico";
import DestinoDaNota from "@/components/DestinoDaNota";
import { CalendarClock, CheckCircle2, ClipboardList, Download, FileText, Info, Lightbulb, MessageSquare, Plus, Send, Trash2, Upload } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import AppointmentChatDialog from "../components/AppointmentChatDialog";
import PortalLayout from "./PortalLayout";
import CorrigirPedidoDialog, { type NotaComPedido } from "../components/CorrigirPedidoDialog";
import { pedidoEhZerado } from "@shared/purchaseOrders";
import SeletorDeHorario from "@/components/SeletorDeHorario";
import BotaoDanfe from "@/components/BotaoDanfe";

const badgeStyle: Record<PortalStatus, string> = { pending: "bg-rvd-blue-pale", scheduled: "bg-rvd-plum-pale", received: "bg-rvd-lilac-blue", completed: "bg-rvd-blue", backlog: "bg-rvd-plum-pale", rejected: "bg-rvd-lilac-blue" };
const nextStep: Record<PortalStatus, string> = { pending: "Aguarde a análise do Operador ou acompanhe as mensagens.", scheduled: "Agendamento confirmado. Prepare a entrega para o horário definido.", received: "Recebimento confirmado. Baixe o comprovante para acompanhar a nota.", completed: "Processo concluído com sucesso.", backlog: "O agendamento está em fila de tratamento pelo Operador.", rejected: "Verifique a conversa para entender a orientação do Operador." };

// Mesma frase do servidor: o fornecedor lê a mesma coisa na tela e na recusa.
const MENSAGEM_XML_INCOMPLETO = "Este XML está incompleto: não traz o destinatário ou o valor da nota. Envie o XML completo da NF-e, como sai do sistema do fornecedor.";

function readAsBase64(file: File) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] || ""); reader.onerror = () => reject(new Error("Não foi possível ler o arquivo XML.")); reader.readAsDataURL(file); }); }

function ReceiptCertificateButton({ appointmentId }: { appointmentId: number }) {
  const certificate = trpc.appointments.receiptCertificate.useQuery({ appointmentId }, { enabled: false });
  const download = async () => {
    const result = await certificate.refetch();
    if (!result.data) return toast.error(result.error?.message || "Não foi possível gerar o comprovante.");
    const { appointment, confirmedByName, confirmedByLogin, scheduledFor, validationToken } = result.data;
    const validationUrl = new URL("/validar-agendamento", window.location.origin);
    validationUrl.searchParams.set("codigo", validationToken);
    try {
      await generateReceiptCertificatePdf({ invoiceNumber: appointment.invoiceNumber, supplierName: appointment.invoiceSupplierName, recipientCnpj: appointment.recipientCnpj, purchaseOrder: appointment.purchaseOrder, scheduledFor, confirmedByName, confirmedByLogin, validationUrl: validationUrl.toString() });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o comprovante.");
    }
  };
  return <Button onClick={download} disabled={certificate.isFetching} variant="ghost" className="h-9 rounded-xl border border-line px-3 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum"><Download className="size-4" />{certificate.isFetching ? "Gerando..." : "Comprovante PDF"}</Button>;
}

function HistoryCard({ item, onChat, onCorrigirPedido, mensagens }: { item: any; onChat: () => void; onCorrigirPedido: () => void; mensagens?: { total: number; naoLidas: number } }) {
  // O botão guarda o total, não só o que falta ler: depois de aberta a
  // conversa, o "Conversar" sozinho não deixava rastro de que ela existiu.
  const naoLidas = mensagens?.naoLidas ?? 0;
  const total = mensagens?.total ?? 0;
  const status = item.status as PortalStatus;
  const confirmed = hasConfirmedAppointmentMoment(status);
  const moment = getAppointmentMomentForDisplay({ status, scheduledFor: item.scheduledFor, receivedAt: item.receivedAt });
  return <article className="rounded-2xl border border-line p-4 transition hover:border-rvd-plum"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-display text-lg font-extrabold text-ink">{item.invoiceNumber ? `Nota ${item.invoiceNumber}` : item.serviceType}</p><span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold text-rvd-plum ${badgeStyle[status]}`}>{statusCopy[status]}</span></div>{item.recipientCnpj && <DestinoDaNota cnpj={item.recipientCnpj} className="mt-2 w-fit !px-3 !py-1.5" />}{confirmed ? <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-rvd-plum"><CalendarClock className="size-4" />{formatAppointmentDate(moment)}{status === "received" && <span className="text-[10px] uppercase tracking-wide">Recebido em</span>}</p> : <p className="mt-2 text-sm font-semibold text-rvd-plum">Aguardando confirmação de data e horário</p>}<p className="mt-2 text-xs leading-5 text-rvd-plum">{nextStep[status]}</p>{item.source === "manual_xml" && item.xmlUrl && <div className="mt-3 flex flex-wrap items-center gap-3"><BotaoDanfe appointmentId={item.id} temXml numero={item.invoiceNumber} ehServico={false} /><a href={item.xmlUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-rvd-plum underline">Ver XML enviado</a></div>}</div><div className="flex shrink-0 flex-wrap gap-2"><Button onClick={onChat} variant="ghost" className={`h-9 rounded-xl border px-3 text-xs font-bold ${naoLidas ? "border-state-stop bg-state-stop-bg text-state-stop hover:bg-state-stop-bg hover:text-state-stop" : "border-line text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum"}`}><MessageSquare className="size-4" />{naoLidas ? `${naoLidas} ${naoLidas === 1 ? "mensagem nova" : "mensagens novas"}` : total ? `Conversar (${total})` : "Conversar"}</Button>{/* Pedido errado no envio é o erro mais comum daqui, e até agora só
                tinha conserto por telefone. Depois de agendada a nota, não: o
                pedido passa a ser o que a doca confere contra a carga. */}
            {status === "pending" && <Button onClick={onCorrigirPedido} variant="ghost" className="h-9 rounded-xl border border-line px-3 text-xs font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum"><ClipboardList className="size-4" />Corrigir pedido</Button>}{status === "scheduled" && <ReceiptCertificateButton appointmentId={item.id} />}</div></div></article>;
}

export default function SupplierDashboard() {
  const [location, setLocation] = useLocation();
  const utils = trpc.useUtils(); const auth = trpc.auth.me.useQuery(); const agenda = trpc.appointments.list.useQuery();
  // Qual conversa tem resposta esperando. O sino do topo diz que existe
  // mensagem nova; sem isto, o fornecedor teria que abrir nota por nota para
  // descobrir em qual. Acompanha o mesmo intervalo do sino.
  const mensagens = trpc.messages.porNota.useQuery(undefined, { refetchInterval: 60_000 });
  const mensagensPorNota = new Map((mensagens.data ?? []).map(linha => [linha.appointmentId, linha])); const logout = trpc.auth.logout.useMutation({ onSuccess: () => setLocation("/") });
  const [xmlFile, setXmlFile] = useState<File | null>(null); const [xmlInputKey, setXmlInputKey] = useState(0);
  // Motivo que impede o envio do XML escolhido. Fica na tela até o fornecedor trocar o arquivo.
  const [problemaDoXml, setProblemaDoXml] = useState<string | null>(null);
  // Para qual unidade esta nota vai. Sai do XML que o fornecedor acabou de
  // escolher, porque é a nota que diz o destinatário — e é o destinatário que
  // decide se o dia pedido está fechado por inventário.
  const [destinatarioDoXml, setDestinatarioDoXml] = useState<string | null>(null); const [pedidos, setPedidos] = useState<string[]>([""]); const [suggestionDate, setSuggestionDate] = useState(""); const [suggestionTime, setSuggestionTime] = useState(""); const [suggestionNotes, setSuggestionNotes] = useState("");
  const [corrigirPedido, setCorrigirPedido] = useState<NotaComPedido | null>(null);
  const [chatTarget, setChatTarget] = useState<(typeof agenda.data extends (infer Item)[] | undefined ? Item : never) | null>(null);
  const createManual = trpc.appointments.createManualXml.useMutation({ onSuccess: () => { setProblemaDoXml(null); toast.success("Agendamento enviado para análise."); setXmlFile(null); setXmlInputKey(key => key + 1); setPedidos([""]); setSuggestionDate(""); setSuggestionTime(""); setSuggestionNotes(""); utils.appointments.list.invalidate(); utils.suggestions.list.invalidate(); }, onError: error => { setProblemaDoXml(error.message); toast.error(error.message); } });
  // Com a nota escolhida, só a parada da unidade para onde ela vai: o inventário
  // do Hospital não é assunto de quem entrega para a LLT, e contar a um cliente
  // o que se passa no estoque de outro é o que este aviso não pode fazer. Sem
  // nota ainda, não há como saber para onde a pessoa vai, e vale a lista.
  const paradasDaNota = useMemo(() => {
    const todas = paradasQueVemAi();
    const digitos = (destinatarioDoXml ?? "").replace(/\D/g, "");
    return digitos ? todas.filter(parada => parada.cnpj === digitos) : todas;
  }, [destinatarioDoXml]);
  // O dia pedido está fechado para a unidade desta nota? Recalculado a cada
  // tecla: o erro aparece junto do campo, e não depois do envio.
  const paradaDoDiaPedido = useMemo(
    () => (suggestionDate && suggestionTime ? paradaNoDia(destinatarioDoXml, new Date(`${suggestionDate}T${suggestionTime}:00`)) : null),
    [destinatarioDoXml, suggestionDate, suggestionTime],
  );
  const visibleAgenda = useMemo(() => agenda.data?.filter(item => item.status !== "backlog") ?? [], [agenda.data]);
  // O filtro do histórico: o fornecedor vê só os agendados, os recebidos, e assim por diante.
  const [filtroDoHistorico, setFiltroDoHistorico] = useState<"todos" | "pending" | "scheduled" | "received" | "completed" | "rejected">("todos");
  const historicoFiltrado = useMemo(
    () => (filtroDoHistorico === "todos" ? visibleAgenda : visibleAgenda.filter(item => item.status === filtroDoHistorico)),
    [visibleAgenda, filtroDoHistorico],
  );
  const contagemDoFiltro = (status: string) => visibleAgenda.filter(item => status === "todos" || item.status === status).length;
  const summary = useMemo(() => ({ pending: visibleAgenda.filter(item => item.status === "pending").length, scheduled: visibleAgenda.filter(item => item.status === "scheduled").length, received: visibleAgenda.filter(item => item.status === "received").length }), [visibleAgenda]);
  useEffect(() => { if (auth.data && auth.data.role !== "supplier") setLocation(homePathFor(auth.data.role as PortalRole)); if (auth.data === null) setLocation("/"); }, [auth.data, setLocation]);
  useEffect(() => { const id = Number(new URLSearchParams(window.location.search).get("chat")); const appointment = agenda.data?.find(item => item.id === id); if (appointment) setChatTarget(appointment); }, [agenda.data, location]);
  if (!auth.data || auth.data.role !== "supplier") return <div className="min-h-screen bg-canvas" />;
  /**
   * Descobre o destinatário do XML escolhido, sem subir nada.
   *
   * Dá para avisar do inventário antes do envio: o fornecedor corrige a data
   * na mesma tela, em vez de receber uma recusa depois de mandar.
   *
   * XML ilegível não vira erro aqui — quem reclama dele é o envio, com a
   * mensagem certa. Aqui ele só deixa de ter destinatário conhecido.
   */
  async function lerDestinatario(arquivo: File | null) {
    if (!arquivo) { setProblemaDoXml(null); return setDestinatarioDoXml(null); }
    try {
      const { lerNotaCompleta } = await import("@shared/notaCompleta");
      const nota = lerNotaCompleta(await arquivo.text());
      setDestinatarioDoXml(nota.destinatario.documento);
      // Sem destinatário ou sem valor, o envio seria recusado: avisa já na escolha do arquivo.
      setProblemaDoXml(!nota.destinatario.documento || nota.totais.notaCents === null ? MENSAGEM_XML_INCOMPLETO : null);
    } catch {
      setDestinatarioDoXml(null);
    }
  }

  async function submit(event: FormEvent) { event.preventDefault(); if (!xmlFile) return toast.error("Selecione o XML da nota fiscal."); if (!xmlFile.name.toLowerCase().endsWith(".xml")) return toast.error("Envie apenas arquivo XML."); const pedidosLimpos = pedidos.map(pedido => pedido.trim()).filter(Boolean); if (!pedidosLimpos.length) return toast.error("Informe o número do pedido de compra."); if (pedidosLimpos.some(pedidoEhZerado)) return toast.error("O pedido não pode ser só zeros. Informe o número do pedido como está na nota."); if ((suggestionDate && !suggestionTime) || (!suggestionDate && suggestionTime)) return toast.error("Preencha data e hora juntas ou deixe a sugestão em branco."); if (paradaDoDiaPedido) return toast.error(motivoDaRecusa(paradaDoDiaPedido, new Date(`${suggestionDate}T${suggestionTime}:00`))); try { createManual.mutate({ fileName: xmlFile.name, xmlBase64: await readAsBase64(xmlFile), purchaseOrder: pedidosLimpos.join(" ").trim(), suggestedFor: suggestionDate && suggestionTime ? new Date(`${suggestionDate}T${suggestionTime}:00`).toISOString() : undefined, suggestionNotes: suggestionNotes.trim() || undefined }); } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível preparar o XML."); } }
  return <PortalLayout user={auth.data} title="Meus agendamentos" subtitle="Envie a nota e acompanhe cada etapa com clareza." onLogout={() => logout.mutate()}><div className="grid gap-8 xl:grid-cols-[0.92fr_1.08fr]"><section className="h-fit overflow-hidden rounded-3xl bg-brand p-6 text-white sm:p-7"><div className="flex items-center gap-3"><span className="rounded-2xl bg-rvd-blue p-3 text-rvd-plum"><Upload className="size-5" /></span><div><p className="text-sm font-bold uppercase tracking-[0.12em] text-on-brand-soft">Novo agendamento</p><h2 className="mt-1 font-display text-xl font-extrabold">Envie sua nota fiscal</h2></div></div><p className="mt-5 text-sm leading-6 text-white/90">Envie o XML da nota e informe o pedido de compra. Se quiser, sugira data e horário para o Operador avaliar.</p><div className="mt-5 rounded-2xl border border-white/35 bg-white/10 p-5"><div className="flex gap-3"><Info className="mt-0.5 size-5 shrink-0 text-on-brand" /><div><p className="text-sm font-bold text-white">Lembrete</p><p className="mt-1 text-xs leading-5 text-white/85">{avisoDaEntrega(destinatarioDoXml)}</p></div></div><dl className="mt-4 grid gap-3 sm:grid-cols-2">{CAMPOS_DO_OPERADOR.map(campo => <div key={campo.rotulo}><dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-on-brand-soft">{campo.rotulo}</dt><dd className="mt-0.5 text-sm font-bold leading-5 text-white">{campo.valor}</dd></div>)}</dl></div>{/* O aviso fica antes do formulário: depois dele seria depois da escolha da data. */}<AvisoDeParada tom="capa" className="mt-5" paradas={paradasDaNota} /><form onSubmit={submit} className="mt-6 space-y-5"><div className="rounded-2xl border border-white/45 bg-white/10 p-5"><FileText className="size-6 text-on-brand" /><Label htmlFor="invoice-xml" className="mt-4 block text-sm font-bold text-white">Arquivo XML da nota</Label><Input key={xmlInputKey} id="invoice-xml" type="file" accept=".xml,application/xml,text/xml" onChange={event => { const escolhido = event.target.files?.[0] ?? null; setXmlFile(escolhido); setProblemaDoXml(null); void lerDestinatario(escolhido); }} className="mt-2 cursor-pointer border-white bg-surface text-rvd-plum" />{xmlFile && <p className="mt-3 truncate text-xs font-bold text-on-brand-soft">Selecionado: {xmlFile.name}</p>}{xmlFile && <DestinoDaNota cnpj={destinatarioDoXml} tom="capa" className="mt-3" />}{problemaDoXml && <p role="alert" className="mt-3 rounded-xl border border-state-stop bg-state-stop-bg p-3 text-sm font-semibold leading-6 text-state-stop">{problemaDoXml}</p>}<div className="mt-6 flex items-center justify-between gap-3"><Label htmlFor="pedido-0" className="block text-sm font-bold text-white">Pedido de compra</Label><button type="button" onClick={() => setPedidos(atual => [...atual, ""])} className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-white/25"><Plus className="size-3.5" />Outro pedido</button></div><p className="mt-1 text-xs text-white/80">Número do pedido que originou esta nota. É por ele que o Operador confere o recebimento. Se a nota cobre mais de um pedido, use o "Outro pedido".</p>
                <div className="mt-2 space-y-2">{pedidos.map((pedido, indice) => <div key={indice} className="flex items-center gap-2"><Input id={`pedido-${indice}`} value={pedido} onChange={event => setPedidos(atual => atual.map((valor, posicao) => posicao === indice ? event.target.value : valor))} required={indice === 0} maxLength={20} placeholder="Ex.: 4504748409" className="border-white bg-surface text-rvd-plum" />{pedidos.length > 1 && <button type="button" title="Remover este pedido" onClick={() => setPedidos(atual => atual.filter((_, posicao) => posicao !== indice))} className="rounded-lg p-2 text-white/70 transition hover:bg-white/15 hover:text-white"><Trash2 className="size-4" /></button>}</div>)}</div></div><div className="rounded-2xl border border-white/35 bg-white/10 p-5"><div className="flex gap-3"><Lightbulb className="mt-0.5 size-5 shrink-0 text-on-brand" /><div><p className="text-sm font-bold">Sugestão de agendamento <span className="font-normal text-white/75">(opcional)</span></p><p className="mt-1 text-xs text-white/80">O Operador poderá aceitá-la e preencher o agendamento automaticamente.</p></div></div><div className="mt-4"><Label className="text-xs font-bold text-white">Data</Label><Input type="date" value={suggestionDate} onChange={event => setSuggestionDate(event.target.value)} className="mt-2 border-white bg-surface text-rvd-plum sm:max-w-[14rem]" /></div>{suggestionDate && <div className="mt-4 rounded-2xl bg-white/10 p-3"><Label className="text-xs font-bold text-white">Horário</Label><SeletorDeHorario data={suggestionDate} valor={suggestionTime} onEscolher={setSuggestionTime} destinatario={destinatarioDoXml} tom="capa" className="mt-2" /></div>}{paradaDoDiaPedido && <p className="mt-3 rounded-xl bg-state-stop px-3 py-2 text-xs font-bold leading-5 text-white">{motivoDaRecusa(paradaDoDiaPedido, new Date(`${suggestionDate}T${suggestionTime}:00`))}</p>}<Label className="mt-4 block text-xs font-bold text-white">Observação</Label><Textarea value={suggestionNotes} onChange={event => setSuggestionNotes(event.target.value)} placeholder="Ex.: preferimos o período da manhã." className="mt-2 min-h-24 border-white bg-surface text-rvd-plum" /></div><Button type="submit" disabled={createManual.isPending || Boolean(paradaDoDiaPedido)} className="h-12 w-full rounded-xl bg-rvd-blue font-bold text-rvd-plum hover:bg-rvd-blue-pale disabled:opacity-60">{createManual.isPending ? "Enviando..." : <>Enviar agendamento <Send className="size-4" /></>}</Button></form></section><section className="panel p-5 sm:p-7"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-center gap-3"><span className="rounded-2xl bg-rvd-blue-pale p-3 text-rvd-plum"><ClipboardList className="size-5" /></span><div><p className="text-sm font-bold uppercase tracking-[0.12em] text-ink-faint">Acompanhamento</p><h2 className="mt-1 font-display text-xl font-extrabold text-ink">Histórico de agendamentos</h2><p className="mt-1 text-sm text-ink-soft">Veja o status e a próxima etapa de cada envio.</p></div></div><div className="flex gap-2"><SummaryBadge label="Em análise" value={summary.pending} /><SummaryBadge label="Agendados" value={summary.scheduled} /><SummaryBadge label="Recebidos" value={summary.received} /></div></div>{agenda.isLoading ? <div className="py-20 text-center text-sm font-bold text-rvd-plum">Carregando histórico...</div> : visibleAgenda.length ? <><div className="mt-7 flex flex-wrap gap-2" role="group" aria-label="Filtrar por status">{FILTROS_DO_HISTORICO.map(filtro => <button key={filtro.valor} type="button" onClick={() => setFiltroDoHistorico(filtro.valor)} aria-pressed={filtroDoHistorico === filtro.valor} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${filtroDoHistorico === filtro.valor ? "border-rvd-plum bg-rvd-plum text-white" : "border-line bg-surface text-rvd-plum hover:bg-rvd-plum-pale"}`}>{filtro.rotulo}<span className="rounded-md bg-black/10 px-1.5 py-0.5 tabular-nums">{contagemDoFiltro(filtro.valor)}</span></button>)}</div>{historicoFiltrado.length ? <div className="mt-4 space-y-3">{historicoFiltrado.map(item => <HistoryCard key={item.id} item={item} mensagens={mensagensPorNota.get(item.id)} onChat={() => setChatTarget(item)} onCorrigirPedido={() => setCorrigirPedido(item)} />)}</div> : <p className="mt-4 rounded-2xl bg-sunken px-6 py-10 text-center text-sm font-bold text-rvd-plum">Nenhum agendamento neste status.</p>}</> : <div className="mt-7 rounded-2xl bg-rvd-plum-pale px-6 py-14 text-center"><CheckCircle2 className="mx-auto size-8 text-rvd-plum" /><h3 className="mt-4 font-display text-lg font-extrabold text-ink">Ainda não há envios</h3><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-ink-soft">Envie o XML da sua primeira nota para iniciar um agendamento.</p></div>}</section></div><CorrigirPedidoDialog nota={corrigirPedido} aberto={Boolean(corrigirPedido)} onFechar={() => setCorrigirPedido(null)} onCorrigido={() => utils.appointments.invalidate()} /><AppointmentChatDialog appointment={chatTarget} currentUserId={auth.data.id} open={Boolean(chatTarget)} onOpenChange={open => { if (!open) { setChatTarget(null); utils.messages.porNota.invalidate(); if (window.location.search.includes("chat=")) setLocation("/fornecedor"); } }} /></PortalLayout>;
}
/** Os filtros do histórico do fornecedor, na ordem em que aparecem. */
const FILTROS_DO_HISTORICO: { valor: "todos" | "pending" | "scheduled" | "received" | "completed" | "rejected"; rotulo: string }[] = [
  { valor: "todos", rotulo: "Todos" },
  { valor: "pending", rotulo: "Em análise" },
  { valor: "scheduled", rotulo: "Agendados" },
  { valor: "received", rotulo: "Recebidos" },
  { valor: "completed", rotulo: "Concluídos" },
  { valor: "rejected", rotulo: "Recusados" },
];

function SummaryBadge({ label, value }: { label: string; value: number }) { return <div className="rounded-xl bg-rvd-plum-pale px-3 py-2 text-center"><p className="text-lg font-extrabold text-rvd-plum">{value}</p><p className="text-[9px] font-bold uppercase tracking-wide text-rvd-plum">{label}</p></div>; }
