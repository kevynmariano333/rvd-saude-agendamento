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

const ESTILO_DO_BOTAO = "inline-flex shrink-0 items-center gap-1 rounded-lg border border-rvd-plum bg-rvd-plum-pale px-2 py-1.5 text-[11px] font-extrabold text-rvd-plum transition hover:bg-rvd-plum hover:text-white disabled:opacity-60";

/**
 * O DANFE da nota, no layout oficial, a partir do XML que ela trouxe.
 *
 * Botão com nome, e não só ícone: é o documento que todo mundo procura na
 * nota, e precisa ser achado de primeira. O PDF sai da conversão do Meu Danfe,
 * que é grátis — nada é buscado na Receita. Nota de serviço não tem DANFE.
 */
export default function BotaoDanfe({ appointmentId, temXml, numero, ehServico, className = "" }: { appointmentId: number; temXml: boolean; numero: string | null; ehServico: boolean; className?: string }) {
  const gerar = trpc.meuDanfe.danfeDaNota.useMutation({
    onSuccess: resposta => {
      if (!resposta) return;
      salvarPdfBase64(resposta.pdf.data, `DANFE-${resposta.numero ?? numero ?? appointmentId}.pdf`);
    },
    onError: erro => toast.error(erro.message),
  });
  if (!temXml || ehServico) return null;
  return (
    <button
      type="button"
      onClick={() => gerar.mutate({ appointmentId })}
      disabled={gerar.isPending}
      title="Baixar o DANFE da nota (PDF)"
      className={`${ESTILO_DO_BOTAO} ${className}`}
    >
      <FileDown className="size-4" />
      {gerar.isPending ? "Gerando…" : "DANFE"}
    </button>
  );
}

/**
 * O XML da nota, baixado como arquivo.
 *
 * Vem pelo servidor, e não pelo link do armazenamento: o link abria o XML
 * numa aba como texto, e a pessoa ainda precisava salvar. Daqui ele já sai
 * como arquivo, ao lado do DANFE.
 */
export function BotaoXml({ appointmentId, temXml, numero, ehServico, className = "" }: { appointmentId: number; temXml: boolean; numero: string | null; ehServico: boolean; className?: string }) {
  const utils = trpc.useUtils();
  const [baixando, setBaixando] = useState(false);
  if (!temXml || ehServico) return null;
  const baixar = async () => {
    setBaixando(true);
    try {
      const { xml } = await utils.appointments.xmlDaNota.fetch({ appointmentId });
      salvarArquivo(new Blob([xml], { type: "application/xml" }), `NFE-${numero ?? appointmentId}.xml`);
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não consegui baixar o XML desta nota.");
    } finally {
      setBaixando(false);
    }
  };
  return (
    <button type="button" onClick={() => void baixar()} disabled={baixando} title="Baixar o XML da nota" className={`${ESTILO_DO_BOTAO} ${className}`}>
      <FileCode2 className="size-4" />
      {baixando ? "Baixando…" : "XML"}
    </button>
  );
}
