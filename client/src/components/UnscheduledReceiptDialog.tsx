import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import { CalendarClock, ClipboardCheck, FileWarning, Search, ShieldAlert, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

function readAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Não foi possível ler o XML."));
    reader.readAsDataURL(file);
  });
}

export default function UnscheduledReceiptDialog({ open, onOpenChange, onRegistered }: { open: boolean; onOpenChange: (open: boolean) => void; onRegistered: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  /**
   * Em que fila a nota entra. São duas situações diferentes entrando pela mesma
   * porta — a carga que já está na doca e a nota que chegou antes do caminhão —,
   * e só quem está registrando sabe qual é.
   */
  const [situacao, setSituacao] = useState<"recebida" | "pendente">("recebida");
  const inputRef = useRef<HTMLInputElement>(null);
  /**
   * A nota pela chave de acesso: digitada, ou bipada do código de barras do
   * DANFE em papel que o motorista traz. Ela chega como se o XML tivesse sido
   * carregado — quem registra não precisa importar arquivo nenhum.
   */
  const [chave, setChave] = useState("");
  const [procurando, setProcurando] = useState(false);
  const [avisoDaBusca, setAvisoDaBusca] = useState<string | null>(null);
  const buscarPelaChave = trpc.meuDanfe.xmlPelaChave.useMutation();
  const receipt = trpc.appointments.registerUnscheduledReceipt.useMutation({
    onSuccess: nota => {
      toast.success(
        nota?.status === "received"
          ? "Recebimento registrado. A nota entrou em Recebido."
          : "Nota registrada. Ela está em Pendente, esperando o agendamento.",
      );
      setFile(null);
      setChave("");
      setAvisoDaBusca(null);
      onOpenChange(false);
      onRegistered();
    },
    onError: error => toast.error(error.message),
  });
  // A recusa de nota repetida fica escrita na janela, e não só no aviso que
  // some sozinho: é uma informação que a pessoa precisa reler enquanto decide
  // o que fazer com a mercadoria que está na mão dela.
  const recusa = receipt.error?.message ?? null;
  const cartao = (ativo: boolean) =>
    `flex flex-1 flex-col items-start gap-1.5 rounded-2xl border px-4 py-4 text-left text-sm transition ${
      ativo ? "border-rvd-plum bg-brand text-white" : "border-line bg-sunken text-ink-soft hover:bg-rvd-plum-pale hover:text-rvd-plum"
    }`;
  const trocarArquivo = (novo: File | null) => {
    receipt.reset();
    setFile(novo);
  };
  const procurarNota = async () => {
    const digitos = chave.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^NFE/, "");
    if (digitos.length !== 44) {
      setAvisoDaBusca("A chave de acesso tem 44 números. Confira o que foi digitado.");
      return;
    }
    setProcurando(true);
    setAvisoDaBusca(null);
    try {
      // A Receita às vezes leva alguns segundos: a tela pergunta de novo, por até meio minuto.
      for (let tentativa = 0; tentativa < 10; tentativa++) {
        const resposta = await buscarPelaChave.mutateAsync({ chave: digitos });
        if (resposta.status === "OK") {
          trocarArquivo(new File([resposta.xml], `NFE-${resposta.chave}.xml`, { type: "text/xml" }));
          toast.success("Nota encontrada. Confira a situação e registre.");
          return;
        }
        if (resposta.status === "NAO_ENCONTRADA") {
          setAvisoDaBusca(resposta.mensagem);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 3_000));
      }
      setAvisoDaBusca("A Receita está demorando para responder. Tente de novo em alguns minutos ou carregue o XML da nota.");
    } catch (erro) {
      setAvisoDaBusca(erro instanceof Error ? erro.message : "Não foi possível buscar a nota pela chave.");
    } finally {
      setProcurando(false);
    }
  };
  const register = async () => {
    if (!file) return toast.error("Selecione o XML da nota fiscal.");
    if (!file.name.toLowerCase().endsWith(".xml")) return toast.error("Envie apenas um arquivo XML.");
    if (file.size > 2 * 1024 * 1024) return toast.error("O XML deve ter até 2 MB.");
    try { receipt.mutate({ fileName: file.name, xmlBase64: await readAsBase64(file), situacao }); } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível preparar o XML."); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent style={{ backgroundColor: "#ffffff", opacity: 1 }} className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden overscroll-contain rounded-[2rem] !border !border-line !bg-surface p-0 opacity-100 shadow-2xl sm:max-w-3xl"><DialogHeader className="border-b border-line bg-surface px-7 py-6"><DialogTitle className="font-display text-2xl font-extrabold text-ink">Recebimento sem agendamento</DialogTitle><DialogDescription className="text-rvd-plum">Registre uma nota que não passou pelo agendamento.</DialogDescription></DialogHeader><div className="bg-surface p-7"><p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-faint">Em que situação a nota entra</p><div className="mt-3 flex flex-col gap-3 sm:flex-row"><button type="button" onClick={() => setSituacao("recebida")} aria-pressed={situacao === "recebida"} className={cartao(situacao === "recebida")}><span className="flex items-center gap-2 font-bold"><ClipboardCheck className="size-5" />Recebida sem agendamento</span><span className={`text-[12px] leading-5 ${situacao === "recebida" ? "text-white/85" : "text-ink-soft"}`}>A carga já chegou e foi conferida. A nota entra em <strong>Recebido</strong>, com a data de agora.</span></button><button type="button" onClick={() => setSituacao("pendente")} aria-pressed={situacao === "pendente"} className={cartao(situacao === "pendente")}><span className="flex items-center gap-2 font-bold"><CalendarClock className="size-5" />Pendente de agendamento</span><span className={`text-[12px] leading-5 ${situacao === "pendente" ? "text-white/85" : "text-ink-soft"}`}>A nota chegou antes do caminhão. Entra em <strong>Pendente</strong>, esperando data.</span></button></div><div className="mt-6"><label htmlFor="chave-recebimento" className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-faint">Chave de acesso da nota</label><div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="chave-recebimento" value={chave} onChange={evento => { setChave(evento.target.value); setAvisoDaBusca(null); }} onKeyDown={evento => { if (evento.key === "Enter") { evento.preventDefault(); void procurarNota(); } }} inputMode="numeric" autoComplete="off" maxLength={80} placeholder="Digite os 44 números ou passe o leitor no código de barras" className="h-12 min-w-0 flex-1 rounded-2xl border border-line bg-surface px-3 font-mono text-[12px] tracking-tight text-ink outline-none focus:border-rvd-plum" /><Button type="button" onClick={() => void procurarNota()} disabled={procurando || !chave.trim()} className="h-12 rounded-2xl bg-brand px-5 font-bold text-white hover:bg-brand/90"><Search className="size-4" />{procurando ? "Buscando a nota…" : "Buscar nota"}</Button></div>{avisoDaBusca && <p className="mt-2 text-sm font-semibold text-state-stop">{avisoDaBusca}</p>}<div className="my-4 flex items-center gap-3 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-faint"><span className="h-px flex-1 bg-line" />ou carregue o XML<span className="h-px flex-1 bg-line" /></div></div><button type="button" onClick={() => inputRef.current?.click()} className="flex min-h-44 w-full flex-col items-center justify-center rounded-3xl border-2 border-dashed border-line bg-[#f5ecf5] p-6 text-center shadow-inner transition hover:bg-rvd-plum-pale"><span className="rounded-2xl bg-surface p-3 text-rvd-plum shadow-sm"><Upload className="size-6" /></span><p className="mt-4 font-bold text-rvd-plum">{file ? file.name : "Clique para carregar o XML da nota"}</p><p className="mt-1 text-sm text-ink-soft">O XML preenche todos os campos automaticamente.</p><input ref={inputRef} type="file" accept=".xml,application/xml,text/xml" className="hidden" onChange={event => trocarArquivo(event.target.files?.[0] ?? null)} /></button>{recusa && <div className="mt-4 flex items-start gap-2 rounded-2xl border border-state-stop bg-state-stop-bg px-4 py-3 text-sm font-bold leading-6 text-state-stop"><ShieldAlert className="mt-0.5 size-4 shrink-0" /><span>{recusa}</span></div>}<div className="mt-4 flex items-center gap-2 panel px-4 py-3 text-sm font-semibold text-rvd-plum"><FileWarning className="size-4" />Não achou pela chave e não tem o XML? Solicite-o ao fornecedor antes de registrar.</div><div className="mt-7 flex justify-end gap-3 bg-surface"><Button variant="ghost" onClick={() => onOpenChange(false)} className="font-bold text-rvd-plum hover:bg-rvd-plum-pale hover:text-rvd-plum">Cancelar</Button><Button onClick={register} disabled={!file || receipt.isPending} className="h-12 rounded-2xl bg-brand px-6 font-bold text-white hover:bg-brand">{receipt.isPending ? "Registrando..." : situacao === "recebida" ? "Registrar recebimento" : "Registrar nota pendente"}</Button></div></div></DialogContent></Dialog>;
}
