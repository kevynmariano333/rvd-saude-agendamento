// A conversão de XML em PDF pela API v2 do Meu Danfe
// (https://meudanfe.com.br/documentacao).
//
// Só a conversão, que é grátis. A busca de nota na Receita pela chave, que o
// Meu Danfe cobra, ficou de fora de propósito: o DANFE sai do XML que a nota
// já trouxe para o RVDlog+.
//
// A chave da API fica só na variável MEUDANFE_API_KEY do Railway. Nada daqui
// escreve no SIAL nem no banco do portal.

export const BASE_DO_MEU_DANFE = "https://api.meudanfe.com.br/v2";

/** Os layouts de PDF que a API gera. "da" é o DANFE/DACTE completo. */
export const MODELOS_DE_PDF = ["da", "simplified", "label", "retail"] as const;
export type ModeloDePdf = (typeof MODELOS_DE_PDF)[number];

const TEMPO_LIMITE_MS = 45_000;

export type ArquivoDoMeuDanfe = { name: string; type: string; format: string; data: string };

/** Erro com a mensagem pronta para mostrar na tela, e o status HTTP que o Meu Danfe devolveu. */
export class ErroDoMeuDanfe extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ErroDoMeuDanfe";
  }
}

/** A chave da API, lida na hora: trocar a variável no Railway vale no próximo deploy. */
function chaveDaApi(): string {
  return (process.env.MEUDANFE_API_KEY ?? "").trim();
}

function mensagemDoErro(status: number): string {
  switch (status) {
    case 400:
      return "O Meu Danfe não aceitou o XML desta nota: está vazio, inválido ou é de um tipo que ele não converte.";
    case 401:
      return "O Meu Danfe não aceitou a chave da API. Confira a variável MEUDANFE_API_KEY no Railway.";
    case 403:
      return "A chave da API do Meu Danfe foi substituída. Gere uma nova na Área do Cliente e atualize a variável MEUDANFE_API_KEY.";
    case 500:
      return "O Meu Danfe não conseguiu gerar o DANFE deste XML. Tente de novo mais tarde.";
    default:
      return `O Meu Danfe respondeu com erro ${status}. Tente de novo mais tarde.`;
  }
}

/** Converte o XML em PDF no layout pedido. Grátis. */
export async function converterXmlEmPdf(xml: string, modelo: ModeloDePdf = "da"): Promise<ArquivoDoMeuDanfe> {
  const chave = chaveDaApi();
  if (!chave) {
    throw new ErroDoMeuDanfe(503, "O DANFE ainda não está disponível: falta a variável MEUDANFE_API_KEY no Railway.");
  }
  let resposta: Response;
  try {
    resposta = await fetch(`${BASE_DO_MEU_DANFE}/fd/convert/xml-to-${modelo}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "text/plain; charset=utf-8", "Api-Key": chave },
      body: xml,
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch (erro) {
    console.error("[Meu Danfe] falha de conexão:", erro);
    throw new ErroDoMeuDanfe(502, "Não foi possível falar com o Meu Danfe agora. Tente de novo em alguns minutos.");
  }
  if (!resposta.ok) throw new ErroDoMeuDanfe(resposta.status, mensagemDoErro(resposta.status));
  return (await resposta.json()) as ArquivoDoMeuDanfe;
}
