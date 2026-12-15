import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { homePathFor, type PortalRole } from "@/lib/portal";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, CheckCircle2, Clock3, Download, FileCode2, FileText, Info, Search, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";
import PortalLayout from "./PortalLayout";

type Modelo = "da" | "simplified" | "label" | "retail";

/** Os layouts de PDF do Meu Danfe, com o nome que o balcão usa. */
const MODELOS: { valor: Modelo; rotulo: string }[] = [
  { valor: "da", rotulo: "DANFE completo" },
  { valor: "simplified", rotulo: "DANFE simplificado" },
  { valor: "label", rotulo: "Etiqueta" },
  { valor: "retail", rotulo: "Varejo" },
];

type StatusDaBusca = "WAITING" | "SEARCHING" | "NOT_FOUND" | "OK" | "ERROR";

const COPIA_DO_STATUS: Record<StatusDaBusca, { texto: string; tom: string; icone: typeof Clock3 }> = {
  WAITING: { texto: "Na fila para consultar na Receita.", tom: "text-state-wait", icone: Clock3 },
  SEARCHING: { texto: "Consultando na Receita…", tom: "text-state-wait", icone: Clock3 },
  NOT_FOUND: { texto: "Nota não encontrada na Receita. Confira a chave.", tom: "text-state-stop", icone: XCircle },
  OK: { texto: "Nota encontrada e guardada na conta do Meu Danfe. Já dá para baixar.", tom: "text-state-go", icone: CheckCircle2 },
  ERROR: { texto: "A consulta falhou. Tente de novo mais tarde; não insista na mesma chave.", tom: "text-state-stop", icone: XCircle },
};

/** Quantas vezes a tela confere sozinha uma busca que ainda está na fila. */
const CONFERENCIAS_AUTOMATICAS = 8;
const INTERVALO_DA_CONFERENCIA_MS = 4_000;

function lerComoBase64(arquivo: File) {
  return new Promise<string>((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] || "");
    leitor.onerror = () => reject(new Error("Não foi possível ler o arquivo XML."));
    leitor.readAsDataURL(arquivo);
  });
}

/** Salva no computador o arquivo que o Meu Danfe devolveu. */
function salvarArquivo(nome: string, conteudo: Blob) {
  const url = URL.createObjectURL(conteudo);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function pdfDeBase64(base64: string) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return new Blob([bytes], { type: "application/pdf" });
}

function nomeEmPdf(nome: string, padrao: string) {
  const base = (nome || padrao).replace(/\.(pdf|xml)$/i, "");
  return `${base}.pdf`;
}

/**
 * Meu Danfe, só para o administrador.
 *
 * Converte XML em PDF (DANFE completo, simplificado, etiqueta ou varejo),
 * busca uma NF-e pela chave e baixa o PDF e o XML de notas já buscadas.
 */
export default function MeuDanfePage() {
  const [, setLocation] = useLocation();
  const auth = trpc.auth.me.useQuery();
  const ehAdmin = auth.data?.role === "admin";
  const logout = trpc.auth.logout.useMutation({ onSuccess: () => setLocation("/") });
  const situacao = trpc.meuDanfe.configurado.useQuery(undefined, { enabled: ehAdmin });

  const [xml, setXml] = useState<File | null>(null);
  const [chaveDoInput, setChaveDoInput] = useState(0);
  const [modeloDaConversao, setModeloDaConversao] = useState<Modelo>("da");
  const [chave, setChave] = useState("");
  const [modeloDoDownload, setModeloDoDownload] = useState<Modelo>("da");
  const [busca, setBusca] = useState<{ chave: string; status: StatusDaBusca; mensagem: string } | null>(null);
  // O resultado da procura no próprio RVDlog+: achou (com o XML) ou não achou.
  const [noPortal, setNoPortal] = useState<{ chave: string; achou: boolean; xml?: string; nota?: string | null } | null>(null);
  const conferencias = useRef(0);

  useEffect(() => {
    if (auth.data && auth.data.role !== "admin") setLocation(homePathFor(auth.data.role as PortalRole));
    if (auth.data === null) setLocation("/");
  }, [auth.data, setLocation]);

  const converter = trpc.meuDanfe.converter.useMutation({
    onSuccess: arquivo => {
      if (!arquivo) return;
      salvarArquivo(nomeEmPdf(arquivo.name, xml?.name ?? "documento"), pdfDeBase64(arquivo.data));
      toast.success("PDF gerado e baixado.");
    },
    onError: erro => toast.error(erro.message),
  });

  const procurar = trpc.meuDanfe.procurarNoPortal.useMutation({
    onSuccess: (resposta, variaveis) => {
      if (!resposta) return;
      if (resposta.achou) {
        setNoPortal({ chave: variaveis.chave, achou: true, xml: resposta.xml, nota: resposta.invoiceNumber });
        salvarArquivo(nomeEmPdf(resposta.pdf.name, `NFE-${variaveis.chave}`), pdfDeBase64(resposta.pdf.data));
        toast.success("Nota achada no RVDlog+. PDF gerado sem custo.");
      } else {
        setNoPortal({ chave: variaveis.chave, achou: false });
      }
    },
    onError: erro => toast.error(erro.message),
  });

  const buscar = trpc.meuDanfe.buscar.useMutation({
    onSuccess: resposta => {
      if (!resposta) return;
      const status = resposta.status as StatusDaBusca;
      setBusca({ chave: resposta.value, status, mensagem: resposta.statusMessage });
      if (status === "WAITING" || status === "SEARCHING") {
        if (conferencias.current < CONFERENCIAS_AUTOMATICAS) {
          conferencias.current += 1;
          setTimeout(() => buscar.mutate({ chave: resposta.value }), INTERVALO_DA_CONFERENCIA_MS);
        }
      }
    },
    onError: erro => toast.error(erro.message),
  });

  const baixarPdf = trpc.meuDanfe.baixarPdf.useMutation({
    onSuccess: arquivo => {
      if (!arquivo) return;
      salvarArquivo(nomeEmPdf(arquivo.name, `NFE-${chave}`), pdfDeBase64(arquivo.data));
    },
    onError: erro => toast.error(erro.message),
  });

  const baixarXml = trpc.meuDanfe.baixarXml.useMutation({
    onSuccess: arquivo => {
      if (!arquivo) return;
      const nome = (arquivo.name || `NFE-${chave}`).replace(/\.(pdf|xml)$/i, "") + ".xml";
      salvarArquivo(nome, new Blob([arquivo.data], { type: "application/xml" }));
    },
    onError: erro => toast.error(erro.message),
  });

  if (!auth.data || !ehAdmin) return <div className="min-h-screen bg-canvas" />;

  const naoConfigurado = situacao.data?.configurado === false;
  const chaveLimpa = chave.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(NFE|CTE)/, "");
  const chaveCompleta = chaveLimpa.length === 44;
  const statusDaBusca = busca && busca.chave === chaveLimpa ? busca : null;
  const copia = statusDaBusca ? COPIA_DO_STATUS[statusDaBusca.status] : null;
  const resultadoNoPortal = noPortal && noPortal.chave === chaveLimpa ? noPortal : null;

  async function gerarPdf() {
    if (!xml) return toast.error("Escolha o arquivo XML.");
    try {
      converter.mutate({ xmlBase64: await lerComoBase64(xml), modelo: modeloDaConversao });
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não foi possível ler o XML.");
    }
  }

  function procurarNoRvdlog() {
    if (!chaveCompleta) return toast.error("Informe a chave de acesso completa, com 44 caracteres.");
    procurar.mutate({ chave: chaveLimpa, modelo: modeloDoDownload });
  }

  function baixarXmlDoPortal() {
    if (!resultadoNoPortal?.xml) return;
    salvarArquivo(`NFE-${chaveLimpa}.xml`, new Blob([resultadoNoPortal.xml], { type: "application/xml" }));
  }

  function buscarNaReceita() {
    if (!chaveCompleta) return toast.error("Informe a chave de acesso completa, com 44 caracteres.");
    conferencias.current = 0;
    buscar.mutate({ chave: chaveLimpa });
  }

  const seletorDeModelo = (valor: Modelo, aoMudar: (modelo: Modelo) => void, id: string) => (
    <select id={id} value={valor} onChange={evento => aoMudar(evento.target.value as Modelo)} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-rvd-plum">
      {MODELOS.map(modelo => <option key={modelo.valor} value={modelo.valor}>{modelo.rotulo}</option>)}
    </select>
  );

  return (
    <PortalLayout user={auth.data} title="Meu Danfe" subtitle="Converta XML em PDF e baixe DANFE e XML pela chave de acesso. Área exclusiva do administrador." onLogout={() => logout.mutate()}>
      <div className="space-y-4">
        {naoConfigurado && (
          <section className="flex gap-3 rounded-2xl border border-state-wait bg-state-wait-bg p-4 text-sm text-ink">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-state-wait" />
            <p><strong>Integração ainda não configurada.</strong> Crie a Api-Key na Área do Cliente do Meu Danfe (menu API / Integração) e cadastre-a no Railway na variável <code className="rounded bg-surface px-1">MEUDANFE_API_KEY</code>. Depois do próximo deploy, esta tela passa a funcionar.</p>
          </section>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="panel p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-rvd-plum-pale p-2.5 text-rvd-plum"><FileText className="size-5" /></span>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Conversão · grátis</p>
                <h2 className="mt-1 font-display text-xl font-extrabold text-ink">XML em PDF</h2>
                <p className="mt-1 text-sm text-ink-soft">NF-e, CT-e, NFC-e, MDF-e, NFS-e e eventos. O tipo é reconhecido pelo próprio XML.</p>
              </div>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <Label htmlFor="meudanfe-xml" className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Arquivo XML</Label>
                <Input key={chaveDoInput} id="meudanfe-xml" type="file" accept=".xml,application/xml,text/xml" onChange={evento => setXml(evento.target.files?.[0] ?? null)} className="mt-2 cursor-pointer border-line bg-surface text-rvd-plum" />
              </div>
              <div>
                <Label htmlFor="meudanfe-modelo-conversao" className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Layout do PDF</Label>
                <div className="mt-2">{seletorDeModelo(modeloDaConversao, setModeloDaConversao, "meudanfe-modelo-conversao")}</div>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => void gerarPdf()} disabled={!xml || converter.isPending || naoConfigurado} className="h-11 flex-1 bg-brand font-bold text-white hover:bg-brand/90">
                  <Download className="size-4" />{converter.isPending ? "Gerando…" : "Gerar e baixar PDF"}
                </Button>
                {xml && <Button variant="ghost" onClick={() => { setXml(null); setChaveDoInput(valor => valor + 1); }} className="h-11 border border-line text-ink-soft">Limpar</Button>}
              </div>
            </div>
          </section>

          <section className="panel p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <span className="rounded-xl bg-rvd-plum-pale p-2.5 text-rvd-plum"><Search className="size-5" /></span>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-ink-faint">Pela chave de acesso</p>
                <h2 className="mt-1 font-display text-xl font-extrabold text-ink">Buscar e baixar NF-e</h2>
                <p className="mt-1 text-sm text-ink-soft">Procura a nota no RVDlog+ e gera o PDF sem custo.</p>
              </div>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <Label htmlFor="meudanfe-chave" className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Chave de acesso (44 caracteres)</Label>
                <Input id="meudanfe-chave" value={chave} onChange={evento => setChave(evento.target.value)} maxLength={80} inputMode="numeric" placeholder="0000 0000 0000 0000 0000 0000 0000 0000 0000 0000 0000" className="mt-2 h-11 border-line bg-surface font-mono text-rvd-plum" />
                <p className="mt-1 text-xs text-ink-faint">{chaveLimpa.length}/44</p>
              </div>
              <p className="flex items-start gap-2 rounded-xl border border-line bg-canvas p-3 text-xs leading-5 text-ink-soft">
                <Info className="mt-0.5 size-4 shrink-0 text-rvd-plum" />
                <span><strong className="text-ink">Grátis apenas para notas que já estão no RVDlog+</strong>, enviadas pelo fornecedor ou registradas no recebimento. Nota que não está no sistema só pode ser buscada no Meu Danfe, que cobra R$ 0,03 por busca.</span>
              </p>
              <div>
                <Label htmlFor="meudanfe-modelo-download" className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Layout do PDF</Label>
                <div className="mt-2">{seletorDeModelo(modeloDoDownload, setModeloDoDownload, "meudanfe-modelo-download")}</div>
              </div>
              <Button onClick={procurarNoRvdlog} disabled={!chaveCompleta || procurar.isPending || naoConfigurado} className="h-11 w-full bg-brand font-bold text-white hover:bg-brand/90">
                <Search className="size-4" />{procurar.isPending ? "Procurando no RVDlog+…" : "Buscar no RVDlog+ e baixar PDF (grátis)"}
              </Button>
              {resultadoNoPortal?.achou && (
                <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
                  <p className="flex items-start gap-2 text-sm font-semibold text-state-go">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" />Nota{resultadoNoPortal.nota ? ` ${resultadoNoPortal.nota}` : ""} achada no RVDlog+. PDF gerado sem custo.
                  </p>
                  <Button variant="outline" onClick={baixarXmlDoPortal} className="h-10 w-full border-line font-bold text-rvd-plum hover:bg-rvd-plum-pale">
                    <FileCode2 className="size-4" />Baixar XML
                  </Button>
                </div>
              )}
              {resultadoNoPortal && !resultadoNoPortal.achou && (
                <div className="space-y-3 rounded-xl border border-state-wait bg-state-wait-bg p-3">
                  <p className="flex items-start gap-2 text-sm font-semibold text-ink">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-state-wait" />Esta nota não está no RVDlog+. A busca grátis só encontra notas que já estão no sistema.
                  </p>
                  <Button onClick={buscarNaReceita} disabled={buscar.isPending || naoConfigurado} variant="outline" className="h-10 w-full border-state-wait font-bold text-ink hover:bg-surface">
                    <Search className="size-4" />{buscar.isPending ? "Consultando…" : "Buscar no Meu Danfe mesmo assim (R$ 0,03)"}
                  </Button>
                </div>
              )}
              {copia && statusDaBusca && (
                <p className={`flex items-start gap-2 rounded-xl border border-line bg-canvas p-3 text-sm font-semibold ${copia.tom}`}>
                  <copia.icone className="mt-0.5 size-4 shrink-0" />{copia.texto}
                </p>
              )}
              <div className="border-t border-line pt-4">
                <p className="text-xs font-bold uppercase tracking-wide text-rvd-plum">Nota já buscada no Meu Danfe</p>
                <p className="mt-1 text-xs text-ink-soft">Para baixar de novo, sem custo, uma nota que já foi buscada lá.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <Button variant="outline" onClick={() => baixarPdf.mutate({ chave: chaveLimpa, modelo: modeloDoDownload })} disabled={!chaveCompleta || baixarPdf.isPending || naoConfigurado} className="h-11 border-line font-bold text-rvd-plum hover:bg-rvd-plum-pale">
                    <Download className="size-4" />{baixarPdf.isPending ? "Baixando…" : "Baixar PDF"}
                  </Button>
                  <Button variant="outline" onClick={() => baixarXml.mutate({ chave: chaveLimpa })} disabled={!chaveCompleta || baixarXml.isPending || naoConfigurado} className="h-11 border-line font-bold text-rvd-plum hover:bg-rvd-plum-pale">
                    <FileCode2 className="size-4" />{baixarXml.isPending ? "Baixando…" : "Baixar XML"}
                  </Button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </PortalLayout>
  );
}
