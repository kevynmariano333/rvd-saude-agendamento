import { trpc } from "@/lib/trpc";
import { FileCode2, FileDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Salva no computador um arquivo que veio do servidor. */
function salvarArquivo(conteudo: Blob, nome: string) {
  const url = URL.createObjectURL(conteudo);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Salva no computador o PDF que veio em base64. */
function salvarPdfBase64(base64: string, nome: string) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  salvarArquivo(new Blob([bytes], { type: "application/pdf" }), nome);
}

/**
 * Baixa o DANFE da nota, no layout oficial, a partir do XML que ela trouxe.
 * O PDF sai da conversão do Meu Danfe, que é grátis — nada é buscado na Receita.
 */
function useDanfe(appointmentId: number, numero: string | null) {
  const gerar = trpc.meuDanfe.danfeDaNota.useMutation({
    onSuccess: resposta => {
      if (!resposta) return;
      salvarPdfBase64(resposta.pdf.data, `DANFE-${resposta.numero ?? numero ?? appointmentId}.pdf`);
    },
    onError: erro => toast.error(erro.message),
  });
  return { baixar: () => gerar.mutate({ appointmentId }), ocupado: gerar.isPending };
}

/**
 * Baixa o XML da nota como arquivo. Vem pelo servidor, e não pelo link do
 * armazenamento: o link abria o XML numa aba como texto.
 */
function useXml(appointmentId: number, numero: string | null) {
  const utils = trpc.useUtils();
  const [ocupado, setOcupado] = useState(false);
  const baixar = async () => {
    setOcupado(true);
    try {
      const { xml } = await utils.appointments.xmlDaNota.fetch({ appointmentId });
      salvarArquivo(new Blob([xml], { type: "application/xml" }), `NFE-${numero ?? appointmentId}.xml`);
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não consegui baixar o XML desta nota.");
    } finally {
      setOcupado(false);
    }
  };
  return { baixar: () => void baixar(), ocupado };
}

const ESTILO_DO_BOTAO = "inline-flex shrink-0 items-center gap-1 rounded-lg border border-rvd-plum bg-rvd-plum-pale px-2 py-1.5 text-[11px] font-extrabold text-rvd-plum transition hover:bg-rvd-plum hover:text-white disabled:opacity-60";

/** O DANFE da nota como botão com nome — usado na tela do fornecedor. */
export default function BotaoDanfe({ appointmentId, temXml, numero, ehServico, className = "" }: { appointmentId: number; temXml: boolean; numero: string | null; ehServico: boolean; className?: string }) {
  const danfe = useDanfe(appointmentId, numero);
  if (!temXml || ehServico) return null;
  return (
    <button type="button" onClick={danfe.baixar} disabled={danfe.ocupado} title="Baixar o DANFE da nota (PDF)" className={`${ESTILO_DO_BOTAO} ${className}`}>
      <FileDown className="size-4" />
      {danfe.ocupado ? "Gerando…" : "DANFE"}
    </button>
  );
}

/**
 * DANFE e XML num bloco só, um em cima do outro: os dois documentos da nota
 * juntos, sem alargar a coluna de ações além da tela.
 */
export function DocumentosDaNota({ appointmentId, numero }: { appointmentId: number; numero: string | null }) {
  const danfe = useDanfe(appointmentId, numero);
  const xml = useXml(appointmentId, numero);
  const metade = "inline-flex items-center gap-1 px-2 py-1 transition hover:bg-rvd-plum hover:text-white disabled:opacity-60";
  return (
    <div role="group" aria-label="Documentos da nota" className="inline-flex shrink-0 flex-col overflow-hidden rounded-lg border border-rvd-plum/50 bg-rvd-plum-pale text-[11px] font-extrabold text-rvd-plum">
      <button type="button" onClick={danfe.baixar} disabled={danfe.ocupado} title="Baixar o DANFE da nota (PDF)" className={metade}>
        <FileDown className="size-3.5" />
        {danfe.ocupado ? "Gerando…" : "DANFE"}
      </button>
      <span aria-hidden className="h-px bg-rvd-plum/30" />
      <button type="button" onClick={xml.baixar} disabled={xml.ocupado} title="Baixar o XML da nota" className={metade}>
        <FileCode2 className="size-3.5" />
        {xml.ocupado ? "Baixando…" : "XML"}
      </button>
    </div>
  );
}
